import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { occurrence, monthlyPayments, validatePlan } from '../public/schedules.js'
import { projection, byCategory, previewRoom, validateCaps } from '../public/limits.js'
import { createApp } from '../server.js'
import { compareMonths, comparisonCSV, budgetStatus, timeline, recentExpenses, parseAmount, validate, shiftMonth, sum, breakdown, csv } from '../public/model.js'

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

test('A budget is optional, independent for each month and persists after restart',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'kliknance-budget-'))
  const file = join(dir,'test.sqlite')
  let app = await start(file)
  t.after(async()=>{ await app.close(); rmSync(dir,{recursive:true}) })
  const path = '/api/budgets'
  const may = path+'/2026-05'
  await app.request('POST','/api/expenses',item)
  assert.deepEqual(await (await app.request('GET',path)).json(),[])
  await app.request('PUT',may,{cents:50000})
  await app.request('PUT',may,{cents:30000})
  await app.request('PUT',path+'/2026-06',{cents:10000})
  await app.close()
  app = await start(file)
  assert.deepEqual(await (await app.request('GET',path)).json(),[
    {month:'2026-05', cents:30000},{month:'2026-06',cents:10000}
  ])
  assert.deepEqual(await (await app.request('DELETE',may)).json(),[{month:'2026-06',cents:10000}])
  assert.equal((await (await app.request('GET','/api/expenses')).json()).length,1)
})

test('Invalid and cross-origin limits never reach storage',async t=>{
  const app = await start(':memory:')
  t.after(app.close)
  const path = '/api/budgets/2026-12'
  for (const cents of [0, -1, 0.1, '100', 100000000000, null])
    assert.equal((await app.request('PUT',path,{cents})).status,400)
  assert.equal((await app.request('PUT','/api/budgets/2025-13',{cents:1})).status,404)
  assert.equal((await app.request('PUT',path,{cents:20},'https://example.org')).status,403)
  assert.deepEqual(await (await app.request('GET','/api/budgets')).json(),[])
})

test('Spendable amount includes today and rounds down in cents',()=>{
  const today = '2024-02-27'
  const status = budgetStatus(10000,5000,'2024-02',today)
  assert.deepEqual(status,{balance:5000,days:3,perDay:1666,progress:50})
  assert.equal(budgetStatus(100,130,'2024-02',today).perDay,0)
  assert.equal(budgetStatus(100,130,'2024-02',today).balance,-30)
  assert.equal(budgetStatus(100,130,'2024-02',today).progress,130)
  assert.equal(budgetStatus(100,50,'2024-01',today).days,0)
  assert.equal(budgetStatus(100,50,'2024-03',today).days,31)
})

test('Daily and cumulative views handle empty days and leap years',()=>{
  const series = timeline([item,item,{...item,date:'2024-02-01',cents:10},{...item,date:'2024-01-31'}],'2024-02')
  assert.equal(series.length,29)
  assert.equal(series[1].total,0)
  assert.equal(series[1].cumulative,10)
  assert.deepEqual(series.at(-1),{date:'2024-02-29',total:246912,count:2,cumulative:246922})
})

test('Recent suggestions use the latest version of each concept',()=>{
  const recent = recentExpenses([item,{...item,title:'CAFÉ',cents:99},{...item,title:'Otro'}])
  assert.equal(recent.length,2)
  assert.equal(recent[0].cents,item.cents)
})

const spend = (date,cents,category='Comida') => ({...item,date,cents,category})

test('Like-for-like comparisons exclude future expenses and later days in the reference month',()=>{
  const data = [spend('2026-01-14',100),spend('2026-01-15',900),spend('2025-12-01',80),spend('2025-12-15',300)]
  const report = compareMonths(data,'2026-01','2025-12','2026-01-14')
  assert.equal(report.delta,20)
  assert.equal(report.a.days,14)
  assert.equal(report.b.days,14)
  assert.equal(report.a.series.at(-1).cumulative,100)
  assert.equal(compareMonths(data,'2026-01','2025-12','2026-01-14',true).delta,620)
})

test('A February reference caps a partial month but preserves closed months in full',()=>{
  const data = [spend('2024-03-01',100),spend('2024-03-30',200),spend('2024-02-29',80)]
  const open = compareMonths(data,'2024-03','2024-02','2024-03-31')
  assert.equal(open.a.days,29)
  assert.equal(open.delta,20)
  const closed = compareMonths(data,'2024-03','2024-02','2024-04-02')
  assert.equal(closed.a.days,31)
  assert.equal(closed.b.days,29)
  assert.equal(closed.delta,220)
})

test('A missing month is not reported as a saving or exported as a comparison',()=>{
  const data = [spend('2025-02-10',100)]
  for (const month of ['2025-02','2025-03','2025-04']) {
    const report = compareMonths(data,month,shiftMonth(month,-1),'2025-05-01')
    assert.equal(report.ready,false)
    assert.equal(report.delta,null)
    assert.equal(comparisonCSV(report),'')
  }
})

test('Category changes reconcile and include purchases unique to either period',()=>{
  const data = [spend('2025-01-02',250,'Ocio'),spend('2025-02-01',101,'Hogar'),
    spend('2025-02-01',30),spend('2025-01-05',30)]
  const report = compareMonths(data,'2025-02','2025-01','2025-03-01')
  assert.deepEqual(report.parts.map(p=>[p.name,p.diff]),[['Ocio',-250],['Hogar',101],['Comida',0]])
  assert.equal(report.parts.reduce((n,p)=>n+p.diff,0),report.delta)
  assert.ok(comparisonCSV(report).endsWith('Total;1,31;2,80;-1,49'))
  assert.equal(comparisonCSV(report).includes(item.title),false)
})

const plan = {...item, date:'2024-01-31', kind:'installments', cents:10000, count:3, interval:1}
const payment = {date:'2024-02-01',month:'2024-01',method:'Crédito',cents:3334}

test('Schedules anchor to month end and return to the original date after February',()=>{
  assert.equal(occurrence(plan,'2023-12'),null)
  assert.equal(occurrence(plan,'2024-02').due,'2024-02-29')
  assert.equal(occurrence(plan,'2024-03').due,'2024-03-31')
  assert.equal(occurrence(plan,'2024-04'),null)
  const annual = {...plan, date:'2024-02-29',kind:'subscription',count:0,interval:12}
  assert.equal(occurrence(annual,'2024-03'),null)
  assert.equal(occurrence(annual,'2025-02').due,'2025-02-28')
  assert.equal(occurrence(annual,'2028-02').due,'2028-02-29')
})

test('Each possible installment count conserves the full purchase price in cents',()=>{
  for (let count=2;count<=120;count++) {
    const amounts = Array.from({length:count},(_,i)=>occurrence({...plan,count},shiftMonth('2024-01',i)).cents)
    assert.equal(amounts.reduce((a,b)=>a+b,0),plan.cents)
    assert.ok(Math.max(...amounts)-Math.min(...amounts)<=1)
  }
  for (const change of [{date:'2099-12-31'},{count:121},{count:1},{count:2.5},{cents:1},{kind:'other'},{interval:12}])
    assert.ok(validatePlan({...plan,...change}))
})

test('A due item becomes one expense on its payment date and deleting it reopens that item',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'kliknance-dues-'))
  const file=join(dir,'test.sqlite')
  let app=await start(file)
  t.after(async()=>{await app.close();rmSync(dir,{recursive:true})})
  const state=await (await app.request('POST','/api/plans',plan)).json()
  const path='/api/plans/'+state.plans[0].id
  assert.deepEqual(state.expenses,[])
  assert.equal(monthlyPayments(state,'2024-01').outstanding,3334)
  assert.equal((await app.request('POST',path+'/pay',{...payment,cents:999})).status,400)
  assert.equal((await app.request('POST',path+'/pay',{...payment,month:'2024-04'})).status,400)
  const responses=await Promise.all([0,1].map(()=>app.request('POST',path+'/pay',payment)))
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,409])
  await app.close()
  app=await start(file)
  const saved=await (await app.request('GET','/api/plans')).json()
  assert.equal(saved.expenses.length,1)
  assert.equal(saved.expenses[0].date,'2024-02-01')
  assert.equal(monthlyPayments(saved,'2024-01').outstanding,0)
  assert.equal(monthlyPayments(saved,'2024-02').outstanding,3333)
  assert.equal((await app.request('PUT',path,{...plan,count:6})).status,409)
  const expensePath='/api/expenses/'+saved.expenses[0].id
  assert.equal((await app.request('PUT',expensePath,{...item,cents:123})).status,400)
  assert.equal((await app.request('DELETE',expensePath)).status,200)
  const reopened=await (await app.request('GET','/api/plans')).json()
  assert.equal(monthlyPayments(reopened,'2024-01').outstanding,3334)
  assert.deepEqual(reopened.links,[])
})

test('Changing a subscription or deleting a plan preserves posted expenses',async t=>{
  const app=await start(':memory:')
  t.after(app.close)
  const subscription={...plan,kind:'subscription',count:0}
  const path='/api/plans'
  assert.equal((await app.request('POST',path,subscription,'https://example.org')).status,403)
  assert.equal((await app.request('POST',path,{})).status,400)
  const state=await (await app.request('POST',path,subscription)).json()
  const route=path+'/'+state.plans[0].id
  assert.equal((await app.request('POST',route+'/pay',{...payment,date:'2099-01-01'})).status,400)
  await app.request('POST',route+'/pay',payment)
  const changed=await (await app.request('PUT',route,{...subscription,cents:3000})).json()
  assert.equal(monthlyPayments(changed,'2024-01').paid,payment.cents)
  assert.equal(monthlyPayments(changed,'2024-02').outstanding,3000)
  const removed=await (await app.request('DELETE',route)).json()
  assert.deepEqual(removed.plans,[])
  assert.deepEqual(removed.links,[])
  assert.equal(removed.expenses[0].cents,payment.cents)
})

const pendingFood = {plan:{category:'Comida'},cents:5000}
test('Remaining budget is net of the pending month, without changing posted spending',()=>{
  const now = projection([item],[pendingFood],130001,'2024-02','2024-02-28')
  assert.equal(now.balance,1545)
  assert.equal(now.spent,123456)
  assert.equal(now.days,2)
  assert.equal(now.perDay,772)
  const paid = projection([item,{cents:5000}],[],130001,'2024-02','2024-02-28')
  assert.equal(paid.balance,now.balance)
  assert.equal(paid.reserved,0)
  const over = projection([item],[pendingFood],125000,'2024-02','2024-02-29')
  assert.equal(over.balance,-3456)
  assert.equal(over.perDay,0)
})

test('Independent caps flag overages first, including a category with only pending items',()=>{
  const parts = byCategory([item],[{plan:{category:'Ocio'},cents:5}],{Comida:item.cents,Ocio:4})
  assert.equal(parts[0].name,'Ocio')
  assert.equal(parts[0].balance,-1)
  assert.equal(parts[0].spent,0)
  assert.equal(parts[1].balance,0)
  assert.equal(parts[2].balance,null)
})

test('Preview replaces the original expense and follows the new date and category',()=>{
  const rows = [{...item,id:1},{...item,id:2,cents:900,date:'2024-03-01'}]
  const caps = {Comida:6500,Ocio:8000}
  const draft = {...item,cents:1400}
  assert.deepEqual(previewRoom(rows,[pendingFood],7000,caps,draft,1),{month:600,category:100})
  assert.deepEqual(previewRoom(rows,[pendingFood],7000,caps,{...draft,category:'Ocio'},1),{month:600,category:6600})
  assert.deepEqual(previewRoom(rows,[],7000,caps,{...draft,date:'2024-03-02'},1),{month:4700,category:4200})
  assert.deepEqual(previewRoom(rows,[],0,{},draft),{month:null,category:null})
  assert.equal(rows[0].cents,item.cents)
})

test('Category limits persist by month, reject invalid batches and leave the monthly budget untouched',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'kliknance-'))
  const file = join(dir,'caps.sqlite')
  let app = await start(file)
  t.after(async()=>{await app.close(); rmSync(dir,{recursive:true})})
  const path = '/api/limits'
  const key = path+'/2024-02'
  const values = {Comida:100900,Salud:3005}
  assert.equal((await app.request('PUT',key,values,'https://example.com')).status,403)
  assert.equal((await app.request('PUT',path+'/2024-13',values)).status,404)
  await app.request('PUT','/api/budgets/2024-02',{cents:200000})
  assert.equal((await app.request('PUT',key,values)).status,200)
  for (const bad of [null,[],true,{Otros:-1},{Otros:0},{Otros:3.2},{Comida:200,Unknown:100},{Salud:'100'}]) {
    assert.ok(validateCaps(bad))
    assert.equal((await app.request('PUT',key,bad)).status,400)
  }
  await app.close()
  app = await start(file)
  assert.deepEqual(await (await app.request('GET',path)).json(),[
    {month:'2024-02',category:'Comida',cents:100900},{month:'2024-02',category:'Salud',cents:3005}
  ])
  await app.request('PUT',path+'/2024-03',{Hogar:1})
  assert.deepEqual(await (await app.request('PUT',key,{})).json(),[{month:'2024-03',category:'Hogar',cents:1}])
  assert.deepEqual(await (await app.request('GET','/api/budgets')).json(),[{month:'2024-02',cents:200000}])
})

test('Payment preview reserves only other bills and distinguishes two months of the same plan',()=>{
  const plan = {id:1,category:'Comida'}
  const bill = {plan,due:'2024-02-10',cents:600}
  const next = {plan,due:'2024-03-10',cents:650}
  const caps = {Comida:1000}
  const paid = {...item,cents:530}
  assert.deepEqual(previewRoom([], [bill],1500,caps,paid,null,bill),{month:970,category:470})
  assert.deepEqual(previewRoom([], [next],1500,caps,{...paid,date:'2024-03-02'},null,bill),{month:320,category:-180})
})
