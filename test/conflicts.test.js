import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server.js'
import { example } from '../public/demo.js'

const item = {date:'2024-02-15',title:'Café y medialunas',category:'Comida',method:'Débito',cents:480000}

async function start(t) {
  const server = createApp(':memory:')
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin = 'http://127.0.0.1:'+server.address().port
  return (method,path='expenses',body)=>fetch(origin+'/api/'+path,{
    method,headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)
  })
}

test('Two edits of the same snapshot produce one winner, then reloading allows a fresh edit',async t=>{
  const api = await start(t)
  const [original] = await (await api('POST','expenses',example()[0])).json()
  const path = 'expenses/'+original.id
  const responses = await Promise.all([1,2].map(cents=>api('PUT',path,{...original,cents,original})))
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409])
  assert.match(await responses.find(r=>r.status===409).json(),/Recargá/)
  const [saved] = await (await api('GET')).json()
  assert.equal(saved.cents,responses.findIndex(r=>r.ok)+1)
  assert.equal((await api('PUT',path,{...saved,cents:3,original:saved})).status,200)
})

test('Stale edits and deletes detect changes in every field without blocking unrelated expenses',async t=>{
  const api = await start(t)
  const [other] = await (await api('POST','expenses',item)).json()
  for (const change of [{title:'Café doble'},{category:'Otros'},{date:'2024-02-16'},{method:'Crédito'},{cents:1}]) {
    const [original] = await (await api('POST','expenses',item)).json()
    const path = 'expenses/'+original.id
    const updated = {...original,...change}
    assert.equal((await api('PUT',path,{...updated,original})).status,200)
    assert.equal((await api('PUT',path,{...item,original})).status,409)
    assert.equal((await api('DELETE',path,{original})).status,409)
    assert.deepEqual((await (await api('GET')).json()).find(r=>r.id===original.id),updated)
    assert.equal((await api('DELETE',path,{original:updated})).status,200)
    assert.equal((await api('PUT',path,{...item,original})).status,404)
  }
  assert.equal((await api('DELETE','expenses/'+other.id,{original:other})).status,200)
})

test('An invalid snapshot cannot fall back to an unconditional edit or delete',async t=>{
  const api = await start(t)
  const [saved] = await (await api('POST','expenses',item)).json()
  const path = 'expenses/'+saved.id
  for (const original of [null,{}, {...saved,id:saved.id+1},{...saved,cents:-1}]) {
    assert.equal((await api('PUT',path,{...item,cents:1,original})).status,400)
    assert.equal((await api('DELETE',path,{original})).status,400)
  }
  assert.equal((await api('DELETE',path,{})).status,400)
  assert.deepEqual(await (await api('GET')).json(),[saved])
})

test('A stale deletion cannot reopen a paid installment after the payment method changes',async t=>{
  const api = await start(t)
  const {plans:[plan]} = await (await api('POST','plans',{...item,kind:'installments',count:2,interval:1})).json()
  const {expenses:[original],links} = await (await api('POST','plans/'+plan.id+'/pay',{
    ...item,month:'2024-02',cents:Math.ceil(item.cents/2)
  })).json()
  const path = 'expenses/'+original.id
  const updated = {...original,method:'Efectivo'}
  assert.equal((await api('PUT',path,{...updated,original})).status,200)
  assert.equal((await api('DELETE',path,{original})).status,409)
  const state = await (await api('GET','plans')).json()
  assert.deepEqual(state.links,links)
  assert.deepEqual(state.expenses,[updated])
})
