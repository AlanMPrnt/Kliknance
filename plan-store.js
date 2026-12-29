import { matchesPayment, validatePlan, occurrence, lockedChange } from './public/schedules.js'
import { dateKey, validate } from './public/model.js'

export function planStore(db, list, add, catalog) {
  db.exec(`PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, date TEXT NOT NULL,
      title TEXT NOT NULL, cents INTEGER NOT NULL CHECK(cents>0), category TEXT NOT NULL,
      method TEXT NOT NULL, interval INTEGER NOT NULL, count INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS payments (
      planId INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      expenseId INTEGER UNIQUE NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
      PRIMARY KEY(planId,month)
    ) STRICT;`)
  const plans = db.prepare('SELECT * FROM plans ORDER BY id DESC')
  const links = db.prepare('SELECT * FROM payments')
  const find = db.prepare('SELECT * FROM plans WHERE id=?')
  const paid = db.prepare('SELECT 1 FROM payments WHERE planId=? AND month=?')
  const linked = db.prepare('SELECT 1 FROM payments WHERE planId=?')
  const create = db.prepare('INSERT INTO plans (kind,date,title,cents,category,method,interval,count) VALUES (?,?,?,?,?,?,?,?)')
  const update = db.prepare('UPDATE plans SET kind=?,date=?,title=?,cents=?,category=?,method=?,interval=?,count=? WHERE id=?')
  const remove = db.prepare('DELETE FROM plans WHERE id=?')
  const payment = db.prepare('SELECT 1 FROM payments WHERE expenseId=?')
  const findExpense = db.prepare('SELECT * FROM expenses WHERE id=?')
  const link = db.prepare('INSERT INTO payments(planId,month,expenseId) VALUES (?,?,?)')
  function snapshot() {
    return {plans:plans.all(),links:links.all(),expenses:list.all()}
  }
  function write(method,route,body) {
    const id = Number(route[1])
    const plan = id && find.get(id)
    if (route[1] && !plan) return [404,'Ya no existe el plan. Actualizá la página.']
    if (method === 'DELETE') {
      remove.run(id)
    } else if (route[2]) {
      if (body?.currency !== undefined && body.currency !== 'ARS') return [400,'Los pagos programados se registran en pesos.']
      const item = occurrence(plan,body?.month)
      if (!item) return [400,'No hay un vencimiento para ese mes.']
      if (paid.get(id,body.month)) return [409,'Ya se registró este pago. Actualizá la página.']
      if (Object.hasOwn(body,'existing')) {
        const {existing,originalPlan} = body
        if (!Number.isSafeInteger(existing?.id) || !originalPlan) return [400,'Elegí un gasto para vincular.']
        const saved = findExpense.get(existing.id)
        const unchanged = (row,original) => row && Object.keys(row).every(key=>row[key]===original[key])
        if (!unchanged(saved,existing) || !unchanged(plan,originalPlan) || payment.get(existing.id))
          return [409,'El gasto o el plan cambió. Recargá la página y revisá el pago.']
        if (!matchesPayment(item,saved)) return [400,'Revisá el monto, la categoría y la fecha del gasto.']
        link.run(id,body.month,saved.id)
        return [200,snapshot()]
      }
      const expense = {title:plan.title,category:plan.category,method:body.method,date:body.date,cents:body.cents}
      const error = validate(expense,catalog.snapshot())
      if (error) return [400,error]
      if (expense.date > dateKey()) return [400,'La fecha de pago no puede ser futura.']
      if (plan.count && item.cents !== expense.cents) return [400,'El monto debe coincidir con la cuota.']
      const result = add.run(expense.date,expense.title,expense.cents,expense.category,expense.method,'ARS')
      link.run(id,body.month,result.lastInsertRowid)
    } else {
      const error = validatePlan(body,catalog.snapshot())
      if (error) return [400,error]
      if (plan && linked.get(id) && lockedChange(plan,body)) return [409,'Ya hay pagos asociados. Conservá las fechas y las cuotas originales.']
      const values = [body.kind,body.date,body.title.trim(),body.cents,body.category,body.method,body.interval,body.count]
      if (plan) update.run(...values,id)
      else create.run(...values)
    }
    return [200,snapshot()]
  }
  function transact(method,route,body) {
    // Recording the expense and marking its occurrence paid must succeed together.
    db.exec('BEGIN IMMEDIATE')
    try {
      const response = write(method,route,body)
      db.exec('COMMIT')
      return response
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  const fixed = db.prepare(`SELECT e.cents FROM payments p JOIN expenses e ON e.id=p.expenseId
    JOIN plans s ON s.id=p.planId WHERE p.expenseId=? AND s.count>0`)
  return { snapshot, transact, linked:id=>payment.get(id), fixedAmount:id=>fixed.get(id)?.cents }
}
