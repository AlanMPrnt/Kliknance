import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server.js'
import { parseAmount, validate, shiftMonth, sum, breakdown, csv } from '../public/model.js'

const item = {title:'Café', cents:123456, date:'2024-02-29', category:'Comida', method:'Débito'}

test('Argentine amounts in cents', () => {
  for (const input of ['1.234,56','1234.56','1234,56']) assert.equal(parseAmount(input),123456)
  assert.equal(parseAmount('1.234'),123400)
  assert.equal(parseAmount('0,1'),10)
  assert.equal(parseAmount('0,01'),1)
  for (const input of ['-1','1.22,33','1,222','1e3','']) assert.ok(Number.isNaN(parseAmount(input)))
})

test('Validate dates, amounts, titles and categories', () => {
  assert.equal(validate(item),'')
  for (const change of [{title:'  '},{category:'X'},{method:'Y'},{date:'2023-02-29'},{cents:0},{cents:1.25},{cents:-5}])
    assert.ok(validate({...item,...change}))
  assert.equal(shiftMonth('2024-01',-1),'2023-12')
  assert.equal(shiftMonth('2025-12',1),'2026-01')
})

test('Totals and category order',()=>{
  const data = [item,item,{...item,category:'Otros',cents:1}]
  assert.equal(sum(data),246913)
  assert.deepEqual(breakdown(data).map(p=>[p.name,p.total]),[['Comida',246912],['Otros',1]])
  assert.equal(sum([]),0)
})

test('CSV escapes quotes and neutralizes formula prefixes',()=>{
  assert.ok(csv([{...item,title:'=1+"2"'}]).includes(`"'=1+""2"""`))
  assert.ok(csv([item]).endsWith('"1234,56"'))
})

async function start(file) {
  const server = createApp(file)
  server.listen(0, '127.0.0.1')
  await once(server,'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  return {
    request:(method, path, body, from=origin)=>fetch(origin+path, {
      method, headers:{origin: from, 'Content-Type':'application/json'}, body:JSON.stringify(body)
    }),
    close:()=>new Promise(resolve=>server.close(resolve))
  }
}

test('Write, reopen, edit and delete a temporary expense',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'kliknance-'))
  const file = join(dir,'test.sqlite')
  let app = await start(file)
  t.after(async()=>{await app.close(); rmSync(dir,{recursive:true})})
  const path = '/api/expenses'
  const [added] = await (await app.request('POST',path,item)).json()
  await app.close()
  app = await start(file)
  assert.deepEqual(await (await app.request('GET',path)).json(),[{...item,id:added.id}])
  const route = path+'/'+added.id
  const [edited] = await (await app.request('PUT',route,{...item,cents:1})).json()
  assert.equal(edited.cents,1)
  assert.deepEqual(await (await app.request('DELETE',route)).json(),[])
  assert.equal((await app.request('DELETE',route)).status,404)
})

test('Only same-origin writes and public assets are allowed',async t=>{
  const app = await start(':memory:')
  t.after(app.close)
  assert.equal((await app.request('POST','/api/expenses',item,'https://example.org')).status,403)
  assert.equal((await app.request('POST','/api/expenses',{})).status,400)
  for (const file of ['/data/kliknance.sqlite','/.git/config','/server.js','/package.json'])
    assert.equal((await app.request('GET',file)).status,404)
  assert.deepEqual(await (await app.request('GET','/api/expenses')).json(),[])
})
