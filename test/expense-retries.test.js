import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { createApp } from '../server.js'
import { dateKey } from '../public/model.js'

const sample = {title:'Café',date:'2026-02-18',category:'Comida',method:'Débito',cents:145050}

async function start(t,file=':memory:') {
  const server = createApp(file)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin = 'http://127.0.0.1:'+server.address().port
  const close = ()=>new Promise(resolve=>server.close(resolve))
  t.after(()=>server.listening && close())
  const request = async (method,body,status=200,id='')=>{
    const response = await fetch(origin+'/api/expenses'+(id?'/'+id:''),{
      method,headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)
    })
    const data = await response.json()
    assert.equal(response.status,status,JSON.stringify(data))
    return data
  }
  return {origin,request,close}
}

function temporaryFile() {
  const dir = mkdtempSync(join(tmpdir(),'kliknance-retry-'))
  return {file:join(dir,'test.sqlite'),cleanup:()=>rmSync(dir,{recursive:true,force:true})}
}

test('Concurrent submissions and a retry after restart produce exactly one expense',async t=>{
  const {file,cleanup} = temporaryFile()
  const app = await start(t,file)
  const body = {...sample,requestId:randomUUID()}
  const expected = [{id:1,...sample}]
  const results = await Promise.all([1,2].map(()=>app.request('POST',body)))
  for (const result of results) assert.deepEqual(result,expected)
  await app.close()
  const {request} = await start(t,file)
  t.after(cleanup)
  assert.deepEqual(await request('POST',body),expected)
  assert.equal((await request('POST',{...body,requestId:randomUUID()})).length,2)
  assert.equal((await request('POST',sample)).length,3)
})

test('Replays never overwrite changes or resurrect a deleted expense',async t=>{
  const {request} = await start(t)
  const body = {...sample,requestId:randomUUID()}
  await request('POST',body)
  await request('POST',{...body,cents:100},409)
  assert.deepEqual(await request('GET'),[{id:1,...sample}])
  const edited = await request('PUT',{...sample,title:'Merienda'},200,1)
  await request('POST',body,409)
  assert.deepEqual(await request('GET'),edited)
  await request('DELETE',undefined,200,1)
  await request('POST',body,409)
  assert.deepEqual(await request('GET'),[])
})

test('Invalid requests leave no expense and do not consume the key',async t=>{
  const {request} = await start(t)
  const body = {...sample,requestId:randomUUID()}
  for (const requestId of ['',null,{},[body.requestId],'invalid'])
    await request('POST',{...body,requestId},400)
  await request('POST',{...body,cents:0},400)
  assert.deepEqual(await request('GET'),[])
  assert.deepEqual(await request('POST',body),[{id:1,...sample}])
})

test('Upgrading a database with existing expenses preserves old rows and IDs',async t=>{
  const {file,cleanup} = temporaryFile()
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT, title TEXT, cents INTEGER, category TEXT, method TEXT
  ) STRICT;`)
  db.prepare('INSERT INTO expenses VALUES (42,?,?,?,?,?)').run(
    sample.date,sample.title,sample.cents,sample.category,sample.method)
  db.close()
  const {request} = await start(t,file)
  t.after(cleanup)
  const body = {...sample,requestId:randomUUID()}
  await request('POST',body)
  assert.deepEqual(await request('POST',body),[{id:43,...sample},{id:42,...sample}])
})

test('A failure recording the key rolls back the expense as well',async t=>{
  const {file,cleanup} = temporaryFile()
  const {request} = await start(t,file)
  const db = new DatabaseSync(file)
  t.after(()=>db.close())
  t.after(cleanup)
  db.exec(`CREATE TRIGGER interrupt BEFORE INSERT ON expense_requests
    BEGIN SELECT RAISE(ABORT,'test'); END`)
  const body = {...sample,requestId:randomUUID()}
  await request('POST',body,500)
  assert.deepEqual(await request('GET'),[])
  db.exec('DROP TRIGGER interrupt')
  assert.deepEqual(await request('POST',body),[{id:1,...sample}])
})

test('A form retries a lost response with the same key, then starts a new expense',async t=>{
  const {origin} = await start(t)
  const nodes = new Map()
  const get = key=>{
    if (!nodes.has(key)) nodes.set(key,{
      dataset:{},classList:{toggle(){}},querySelector:get,querySelectorAll:()=>[],
      setAttribute(){},addEventListener(name,fn){this[name]=fn},focus(){},
      showModal(){this.open=true},close(){this.open=false}
    })
    return nodes.get(key)
  }
  const globals = {
    document:Object.assign(get('document'),{documentElement:get('html')}),
    window:get('window'),location:{search:'',hash:'#resumen'},
    localStorage:{},ResizeObserver:class {observe(){}}
  }
  for (const [name,value] of Object.entries(globals)) {
    globalThis[name] = value
    t.after(()=>{delete globalThis[name]})
  }
  // Skip only the toast timer. HTTP requests use real timers.
  const schedule = setTimeout
  t.mock.method(globalThis,'setTimeout',(fn,delay,...args)=>
    delay === 2800 ? 0 : schedule(fn,delay,...args))
  const nativeFetch = fetch
  const keys = []
  t.mock.method(globalThis,'fetch',async (path,options)=>{
    const response = await nativeFetch(origin+path,{...options,headers:{...options.headers,origin}})
    if (options.method === 'POST') {
      keys.push(JSON.parse(options.body).requestId)
      if (keys.length === 1) {
        await response.text()
        throw new TypeError('Lost response')
      }
    }
    return response
  })
  await import('../public/app.js')
  assert.ok(!get('#error').textContent,get('#error').textContent)
  const fields = {...sample,amount:'1.450,50',date:dateKey(),again:'on'}
  t.mock.method(globalThis,'FormData',function(){return Object.entries(fields)})
  document.click({preventDefault(){},target:{closest:()=>({dataset:{act:'new'}})}})
  const submit = ()=>get('form').onsubmit({preventDefault(){},target:get('form')})
  const saved = async ()=>(await nativeFetch(origin+'/api/expenses')).json()
  await submit()
  assert.match(get('#warning').textContent,/Volvé a guardar desde este formulario/)
  assert.ok(get('#modal').open)
  assert.equal((await saved()).length,1)
  await submit()
  assert.equal(keys[0],keys[1])
  assert.equal((await saved()).length,1)
  assert.match(get('#saved').textContent,/Gasto guardado/)
  delete fields.again
  await submit()
  assert.notEqual(keys[1],keys[2])
  assert.equal((await saved()).length,2)
  assert.equal(get('#modal').open,false)
})
