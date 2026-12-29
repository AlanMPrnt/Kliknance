import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createApp } from '../server.js'
import { matchesPayment, monthlyPayments, occurrence } from '../public/schedules.js'
import { paymentTools } from '../public/payments.js'

const expense = {title:'Monitor local',date:'2024-02-02',category:'Compras',method:'Crédito',cents:3334}
const plan = {...expense,title:'Monitor',kind:'installments',date:'2024-01-31',count:3,interval:1,cents:10000}

async function fixture(t) {
  const server = createApp(':memory:')
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const origin = 'http://127.0.0.1:'+server.address().port
  async function request(method,path,body,status=200) {
    const response = await fetch(origin+'/api/'+path,{
      method,headers:{origin,'Content-Type':'application/json'},body:JSON.stringify(body)
    })
    const data = await response.json()
    assert.equal(response.status,status,JSON.stringify(data))
    return data
  }
  const [existing] = await request('POST','expenses',expense)
  const [originalPlan] = (await request('POST','plans',plan)).plans
  return {request,body:{month:'2024-01',existing,originalPlan}}
}

test('Matches only the same amount and category within 31 days, through today',()=>{
  const item = occurrence(plan,'2024-01')
  const matches = change=>matchesPayment(item,{...expense,...change},'2024-03-31')
  for (const date of ['2023-12-31','2024-03-02']) assert.ok(matches({date}))
  for (const change of [{date:'2023-12-30'},{date:'2024-03-03'},{cents:3333},{category:'Ocio'}])
    assert.equal(matches(change),false)
  assert.equal(matchesPayment(item,expense,'2024-02-01'),false)
})

test('Linking across months preserves the expense and prevents double use',async t=>{
  const {request,body} = await fixture(t)
  const second = (await request('POST','plans',plan)).plans[0]
  const result = await request('POST','plans/1/pay',body)
  assert.deepEqual(result.expenses,[body.existing])
  assert.equal(monthlyPayments(result,'2024-01').paid,3334)
  assert.equal(monthlyPayments(result,'2024-02').paid,0)
  await request('POST','plans/1/pay',body,409)
  await request('POST','plans/2/pay',{...body,originalPlan:second},409)
  await request('PUT','expenses/1',{...expense,cents:3335},400)
  assert.deepEqual(await request('GET','plans'),result)
  await request('DELETE','plans/1')
  assert.deepEqual(await request('GET','expenses'),[body.existing])
})

test('Invalid, stale or missing selections never create a new expense or a link',async t=>{
  const {request,body} = await fixture(t)
  const link = (changes,status)=>request('POST','plans/1/pay',{...body,...changes},status)
  await link({existing:null},400)
  await link({month:'2024-02'},400)
  await request('PUT','plans/1',{...plan,title:'Cambio de plan'})
  await link({},409)
  await request('PUT','plans/1',plan)
  await request('PUT','expenses/1',{...expense,method:'Débito'})
  await link({},409)
  const state = await request('GET','plans')
  assert.equal(state.expenses.length,1)
  assert.deepEqual(state.links,[])
  await request('DELETE','expenses/1')
  await link({},409)
  assert.deepEqual(await request('GET','expenses'),[])
})

test('Demo asks for a selection and links only the chosen expense without writing',async t=>{
  globalThis.document = {querySelector:()=>null}
  t.after(()=>{ delete globalThis.document })
  let html,submit
  const ctx = {
    demo:true, month:'2024-01', rows:[],esc:s=>s,options:()=>'',fmt:new Intl.NumberFormat('es-AR'),
    compact:()=> '•••••',dialog:(_,body,label,save)=>{html=body;submit=save},
    render(){},notice(){},api(){assert.fail('demo must stay local')}
  }
  const tools = paymentTools(ctx)
  await tools.load()
  const {due,cents,plan} = tools.ledger(ctx.month).pending.find(p=>p.plan.id===1)
  const sample = {...expense,date:due,cents,category:plan.category,title:'Gimnasio'}
  ctx.rows = [{...sample,id:1},{...sample,id:2},{...sample,id:3,cents:cents+1}]
  tools.actions.pay('1')
  assert.match(html,/data-act="linkExpense"/)
  tools.actions.linkExpense('1')
  assert.equal(html.match(/type="radio"/g).length,2)
  assert.doesNotMatch(html,/checked|2950000|29.500/)
  await assert.rejects(submit({expenseId:'3'}),/Elegí/)
  assert.equal(tools.ledger(ctx.month).paid,0)
  await submit({expenseId:'2'})
  assert.equal(ctx.rows.length,3)
  assert.equal(tools.ledger(ctx.month).paidItems[0].expense.id,2)
  assert.equal(tools.linked(1),false)
})

test('The payment dialog sends the original selection to SQLite and refreshes both lists',async t=>{
  const {request} = await fixture(t)
  await request('POST','plans',plan)
  globalThis.document = {querySelector:()=>null}
  t.after(()=>{ delete globalThis.document })
  let html,submit
  const ctx = {
    month:'2024-01',rows:[],esc:s=>s,options:()=>'',fmt:new Intl.NumberFormat('es-AR'),
    compact:n=>String(n),dialog:(_,body,label,save)=>{html=body;submit=save},
    render(){},notice(){},
    api:(method,id,data,collection)=>request(method,collection+(id?'/'+id:''),data)
  }
  const tools = paymentTools(ctx)
  await tools.load()
  tools.actions.linkExpense('1')
  assert.match(html,/Monitor local/)
  await submit({expenseId:'1'})
  assert.equal(tools.fixed(1),true)
  assert.deepEqual(ctx.rows,[{...expense,id:1}])
  tools.actions.pay('2')
  assert.doesNotMatch(html,/linkExpense/)
  await tools.load()
  assert.equal(tools.ledger(ctx.month).paidItems[0].expense.id,1)
})
