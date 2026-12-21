import test from 'node:test'
import assert from 'node:assert/strict'
import { priorPending } from '../public/schedules.js'
import { paymentTools } from '../public/payments.js'

const plans = [
  {id:1,date:'2024-01-31',interval:1,count:3,cents:100},
  {id:2,date:'2023-02-28',interval:12,count:0,cents:250},
  {id:3,date:'2025-01-01',interval:1,count:0,cents:300}
]

test('Previous months include annual renewals and exact installment cents, oldest first',()=>{
  const state = {plans,expenses:[],links:[]}
  assert.deepEqual(priorPending(state,'2023-02'),[])
  assert.deepEqual(priorPending(state,'2025-01'),[
    {key:'2023-02',count:1,cents:250},
    {key:'2024-01',count:1,cents:34},
    {key:'2024-02',count:2,cents:283},
    {key:'2024-03',count:1,cents:33}
  ])
})

test('A late payment clears only its due month and deletion restores it',()=>{
  const state = {
    plans:[plans[0]],
    expenses:[{id:8,date:'2024-03-10',cents:34}],
    links:[{planId:1,month:'2024-01',expenseId:8}]
  }
  assert.deepEqual(priorPending(state,'2024-02'),[])
  assert.deepEqual(priorPending(state,'2024-03'),[{key:'2024-02',count:1,cents:33}])
  state.expenses = []
  assert.deepEqual(priorPending(state,'2024-02'),[{key:'2024-01',count:1,cents:34}])
})

test('Demo summary keeps totals separate, masks amounts and opens the selected month',async t=>{
  globalThis.document = {querySelector:()=>null}
  t.after(()=>{ delete globalThis.document })
  const ctx = {
    demo:true,month:'2026-10',rows:[],esc:s=>s,monthName:key=>key,
    compact:cents=>ctx.hidden?'•••••':'ARS'+cents,
    setMonth:key=>{ctx.month=key}
  }
  const payments = paymentTools(ctx)
  await payments.load()
  assert.doesNotMatch(payments.view(),/priorPayments/)
  ctx.month = '2026-12'
  const summary = () => payments.view().match(/<details[^]*?<\/details>/)[0]
  assert.match(summary(),/6 pagos pendientes de meses anteriores/)
  assert.match(summary(),/ARS20583334/)
  assert.match(summary(),/data-act="dueMonth" data-value="2026-11"/)
  assert.equal(payments.ledger(ctx.month).outstanding,12711666)
  ctx.hidden = true
  assert.doesNotMatch(summary(),/ARS/)
  assert.equal(summary().match(/•••••/g).length,3)
  payments.actions.dueMonth('2026-11')
  assert.equal(ctx.month,'2026-11')
  assert.match(summary(),/3 pagos pendientes de meses anteriores/)
})
