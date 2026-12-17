import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createBackup } from '../backup.js'
import { createApp } from '../server.js'

function sandbox(t) {
  const dir = mkdtempSync(join(tmpdir(),'kliknance respaldo-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return {dir,source:join(dir,'origen.sqlite'),dest:join(dir,'copias privadas')}
}

async function openApp(t,file) {
  const server = createApp(file)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin = 'http://127.0.0.1:'+server.address().port
  return async (path,method='GET',data)=>{
    const response = await fetch(origin+'/api/'+path,{
      method,headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(data)
    })
    assert.equal(response.status,200)
    return response.json()
  }
}

test('Live backups reopen in Kliknance with exact cents, budgets, plans and payment links',async t=>{
  const {source,dest} = sandbox(t)
  const api = await openApp(t,source)
  const item = {title:'Café de ejemplo',category:'Comida',date:'2024-02-29',method:'Débito',cents:123456}
  const budgets = await api('budgets/2024-02','PUT',{cents:2000000})
  await api('plans','POST',{...item,kind:'recurring',interval:1,count:0})
  const snapshot = await api('plans/1/pay','POST',{...item,month:'2024-02'})
  const first = await createBackup(source,dest)
  await api('expenses','POST',{...item,cents:1})
  const second = await createBackup(source,dest)
  assert.notEqual(first,second)
  const restored = await openApp(t,first)
  assert.deepEqual(await restored('plans'),snapshot)
  assert.deepEqual(await restored('budgets'),budgets)
  const later = await openApp(t,second)
  assert.equal((await later('expenses')).length,2)
  await restored('expenses/1','DELETE')
  assert.equal((await api('plans')).links.length,1)
})

test('WAL backup includes committed rows and excludes an unfinished write',async t=>{
  const {source,dest} = sandbox(t)
  const db = new DatabaseSync(source)
  try {
    db.exec(`PRAGMA journal_mode=WAL;
      CREATE TABLE expenses(id,date,title,cents,category,method);
      CREATE TABLE extra(value);
      INSERT INTO extra VALUES(1);
      BEGIN IMMEDIATE;
      INSERT INTO extra VALUES(2);`)
    const file = await createBackup(source,dest)
    assert.deepEqual(readdirSync(dirname(file)),['kliknance.sqlite'])
    const copy = new DatabaseSync(file,{readOnly:true})
    try {
      assert.equal(copy.prepare('SELECT sum(value) AS n FROM extra').get().n,1)
      assert.equal(copy.prepare('PRAGMA journal_mode').get().journal_mode,'delete')
    } finally { copy.close() }
    db.exec('COMMIT')
    assert.equal(db.prepare('SELECT sum(value) AS n FROM extra').get().n,3)
  } finally { db.close() }
})

test('Missing, unrelated and inconsistent databases never produce a successful snapshot',async t=>{
  const {source,dest} = sandbox(t)
  await assert.rejects(createBackup(source,dest))
  assert.equal(existsSync(source),false)
  const db = new DatabaseSync(source)
  try {
    db.exec('CREATE TABLE unrelated(id INTEGER PRIMARY KEY)')
    await assert.rejects(createBackup(source,dest))
    db.exec(`PRAGMA foreign_keys=OFF;
      CREATE TABLE expenses(id,date,title,cents,category,method);
      CREATE TABLE broken(id INTEGER REFERENCES unrelated(id));
      INSERT INTO broken VALUES(1)`)
    await assert.rejects(createBackup(source,dest),/integridad/)
    assert.deepEqual(readdirSync(dest),[])
  } finally { db.close() }
})

test('CLI resolves the database by script location and accepts a destination with spaces',t=>{
  const {dir,dest} = sandbox(t)
  const script = join(dir,'backup.mjs')
  copyFileSync(new URL('../backup.js',import.meta.url),script)
  const run = ()=>spawnSync(process.execPath,[script,dest],{cwd:tmpdir(),encoding:'utf8'})
  assert.equal(run().status,1)
  mkdirSync(join(dir,'data'))
  const db = new DatabaseSync(join(dir,'data','kliknance.sqlite'))
  db.exec('CREATE TABLE expenses(id,date,title,cents,category,method)')
  db.close()
  const result = run()
  assert.equal(result.status,0,result.stderr)
  assert.match(result.stdout,/Respaldo verificado/)
  assert.equal(existsSync(join(dest,readdirSync(dest)[0],'kliknance.sqlite')),true)
})
