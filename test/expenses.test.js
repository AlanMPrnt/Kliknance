import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { occurrence, monthlyPayments, validatePlan } from '../public/schedules.js'
import { createApp } from '../server.js'
import { catalog, catalogError, inCurrency, compareMonths, comparisonCSV, budgetStatus, timeline, recentExpenses, parseAmount, validate, shiftMonth, sum, breakdown, csv } from '../public/model.js'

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
  assert.deepEqual(await (await app.request('GET',path)).json(),[{...item,id:added.id,currency:'ARS'}])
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

test('Old SQLite rows remain ARS and USD survive edits and restarts',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'kliknance-currency-'))
  const file = join(dir,'test.sqlite')
  const old = new DatabaseSync(file)
  old.exec(`CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,title TEXT NOT NULL,cents INTEGER NOT NULL CHECK(cents>0),
    category TEXT NOT NULL,method TEXT NOT NULL) STRICT;
    INSERT INTO expenses VALUES(1,'2024-02-29','Café',123456,'Comida','Débito')`)
  old.close()
  let app = await start(file)
  t.after(async()=>{ await app.close(); rmSync(dir,{recursive:true}) })
  const path = '/api/expenses'
  for (const currency of ['usd','EUR','',null,2])
    assert.equal((await app.request('POST',path,{...item,currency})).status,400)
  const usd = {...item,cents:1299,currency:'USD'}
  const [created,prior] = await (await app.request('POST',path,usd)).json()
  assert.deepEqual(prior,{...item,id:1,currency:'ARS'})
  assert.deepEqual(created,{...usd,id:2})
  await app.close()
  app = await start(file)
  const saved = await (await app.request('GET',path)).json()
  assert.deepEqual(saved,[created,prior])
  const [edited] = await (await app.request('PUT',path+'/2',{...item,cents:100})).json()
  assert.equal(edited.currency,'USD')
  const [converted] = await (await app.request('PUT',path+'/2',{...item,currency:'ARS'})).json()
  assert.equal(converted.currency,'ARS')
})

test('Monthly totals, comparisons and exports stay in one currency',()=>{
  const usd = {...item,currency:'USD',cents:199}
  const data = [item,usd,{...usd,date:'2024-01-10',cents:120},{...item,date:'2024-01-10'}]
  const dollars = inCurrency(data,'USD')
  assert.equal(sum(dollars),319)
  assert.equal(sum(inCurrency(data,'ARS')),item.cents*2)
  const report = compareMonths(data,'2024-02','2024-01','2025-01-01',false,'USD')
  assert.equal(report.delta,79)
  assert.equal(report.a.total,199)
  assert.equal(report.parts[0].amount,199)
  assert.match(comparisonCSV(report),/Diferencia USD/)
  assert.match(csv(dollars),/Monto USD/)
  assert.throws(()=>csv(data),/una moneda/)
})

test('Custom names persist locally and a rename follows expenses, plans and payments',async t=>{
  const dir = mkdtempSync(join(tmpdir(),'kliknance-catalog-'))
  const file = join(dir,'test.sqlite')
  let app = await start(file)
  t.after(async()=>{ await app.close(); rmSync(dir,{recursive:true}) })
  const save = async changes=>assert.equal((await app.request('POST','/api/catalog',changes)).status,200)
  await save({kind:'category',name:'Mascotas'})
  await save({kind:'method',name:'Visa personal'})
  const custom = {category:'Mascotas',method:'Visa personal'}
  assert.equal((await app.request('POST','/api/expenses',{...item,...custom,currency:'USD'})).status,200)
  const state = await (await app.request('POST','/api/plans',{...plan,...custom})).json()
  await save({kind:'category',previous:'Mascotas',name:'Veterinaria'})
  await save({kind:'method',previous:'Visa personal',name:'Mi tarjeta'})
  await app.close()
  app = await start(file)
  const lists = await (await app.request('GET','/api/catalog')).json()
  assert.equal(lists.category.at(-1),'Veterinaria')
  assert.equal(lists.method.at(-1),'Mi tarjeta')
  assert(!lists.category.includes('Mascotas'))
  assert.equal((await app.request('POST','/api/expenses',{...item,...custom})).status,400)
  const path = '/api/plans/'+state.plans[0].id+'/pay'
  assert.equal((await app.request('POST',path,{...payment,currency:'USD'})).status,400)
  const after = await (await app.request('POST',path,{...payment,method:'Mi tarjeta'})).json()
  assert.equal(after.expenses.length,2)
  for (const row of [...after.plans,...after.expenses]) {
    assert.equal(row.category,'Veterinaria')
    assert.equal(row.method,'Mi tarjeta')
  }
  const paid = after.expenses.find(r=>r.id===after.links[0].expenseId)
  assert.equal(paid.currency,'ARS')
  assert.equal((await app.request('PUT','/api/expenses/'+paid.id,{...paid,currency:'USD'})).status,400)
})

test('Catalog rejects duplicates, unknown fields, unsafe names and cross-origin edits',async t=>{
  const app = await start(':memory:')
  t.after(app.close)
  const path = '/api/catalog'
  const initial = await (await app.request('GET',path)).json()
  for (const row of [{kind:'method',name:'DEBITO'},{kind:'title',name:'Otro'},
    {kind:'category',previous:'Comida',name:'hogar'},{kind:'method',previous:'Falta',name:'Tarjeta'},
    ...['','=1',' Malo','A\nB','a'.repeat(37),null].map(name=>({kind:'category',name}))])
    assert.equal((await app.request('POST',path,row)).status,400)
  assert.equal((await app.request('POST',path,{kind:'method',name:'Visa'},'https://example.org')).status,403)
  assert.deepEqual(await (await app.request('GET',path)).json(),initial)
})

test('Payment nicknames reject long numbers without echoing them back', () => {
  const digits = '7'.repeat(12)
  for (const name of [digits, 'Visa ' + '1111 '.repeat(4).trim(), 'Cuenta ' + '8'.repeat(22),
    'Banco ' + '2222-'.repeat(3) + '2222', 'Otro ' + '３３３３\u202f'.repeat(3) + '３３３３',
    'Tarjeta ' + '4444.'.repeat(2) + '4444', 'Cuenta ' + '55/'.repeat(6) + '5',
    'Un apodo de tarjeta largo ' + digits]) {
    const error = catalogError(catalog,'method',undefined,name)
    assert.match(error, /últimos 4/)
    assert.ok(!error.includes(name))
  }
  for (const name of ['Visa 1234', 'Banco 2026 •••• 1234', 'Cuenta ' + '6'.repeat(11)])
    assert.equal(catalogError(catalog,'method',undefined,name), '')
  assert.equal(catalogError(catalog,'category',undefined,'Proyecto ' + digits), '')
})

test('A rejected payment method never reaches the catalog, expenses, plans or CSV', async t => {
  const app = await start(':memory:')
  t.after(app.close)
  const read = async path => (await app.request('GET',path)).json()
  const before = await read('/api/catalog')
  const state = await (await app.request('POST','/api/plans',plan)).json()
  const paid = await (await app.request('POST','/api/plans/'+state.plans[0].id+'/pay',
    {...payment,method:plan.method})).json()
  const name = 'Cuenta ' + '9'.repeat(22)
  for (const previous of [undefined,plan.method]) {
    const response = await app.request('POST','/api/catalog',{kind:'method',previous,name})
    assert.equal(response.status,400)
    const message = await response.json()
    assert.match(message,/últimos 4/)
    assert.ok(!message.includes(name))
  }
  assert.deepEqual(await read('/api/catalog'),before)
  assert.deepEqual(await read('/api/plans'),paid)
  assert.ok(!csv(await read('/api/expenses')).includes(name))
})

test('A legacy payment method remains usable and can be renamed to a safe nickname', async t => {
  const dir = mkdtempSync(join(tmpdir(),'kliknance-legacy-method-'))
  const file = join(dir,'test.sqlite')
  let app = await start(file)
  t.after(async()=>{ await app.close(); rmSync(dir,{recursive:true}) })
  await app.request('POST','/api/expenses',item)
  await app.close()
  const db = new DatabaseSync(file)
  const legacy = 'Cuenta ' + '8'.repeat(16)
  db.prepare("UPDATE catalog SET name=? WHERE kind='method' AND name=?").run(legacy,item.method)
  db.prepare('UPDATE expenses SET method=?').run(legacy)
  db.close()
  app = await start(file)
  const [expense] = await (await app.request('GET','/api/expenses')).json()
  assert.equal(expense.method,legacy)
  assert.equal((await app.request('PUT','/api/expenses/'+expense.id,{...expense,cents:500})).status,200)
  const rename = {kind:'method',previous:legacy,name:'Cuenta 8888'}
  assert.equal((await app.request('POST','/api/catalog',rename)).status,200)
  const [updated] = await (await app.request('GET','/api/expenses')).json()
  assert.deepEqual(updated,{...expense,method:rename.name,cents:500})
})
