import { validate, daysIn, shiftMonth, sum } from './model.js'

export const kinds = { recurring:'Gasto fijo', subscription:'Suscripción', installments:'Compra en cuotas' }

export function validatePlan(plan, lists) {
  if (plan?.currency !== undefined && plan.currency !== 'ARS') return 'Los planes se registran en pesos.'
  const error = validate(plan, lists)
  if (error) return error
  if (typeof plan.kind !== 'string' || !Object.hasOwn(kinds,plan.kind)) return 'Elegí un tipo de pago.'
  if (![1,12].includes(plan.interval)) return 'Elegí una frecuencia mensual o anual.'
  if (plan.kind === 'installments') {
    if (plan.interval !== 1 || !Number.isInteger(plan.count) || plan.count < 2 || plan.count > 120)
      return 'Ingresá entre 2 y 120 cuotas mensuales.'
    if (plan.cents < plan.count) return 'Cada cuota debe ser de al menos un centavo.'
    if (shiftMonth(plan.date.slice(0,7),plan.count-1) > '2099-12') return 'La última cuota supera diciembre de 2099.'
  } else if (plan.count !== 0) return 'Solo las compras en cuotas tienen una cantidad fija.'
  return ''
}

export function lockedChange(plan,next) {
  return plan.kind !== next.kind || plan.date !== next.date || plan.interval !== next.interval ||
    plan.count !== next.count || (plan.kind === 'installments' && plan.cents !== next.cents)
}

// Anchor on the original day, so January 31 becomes February 28/29 and then March 31.
export function occurrence(plan,month) {
  if (typeof month !== 'string' || !/^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(month)) return null
  const [y,m,day] = plan.date.split('-').map(Number)
  const offset = (Number(month.slice(0,4))-y)*12 + Number(month.slice(5)) - m
  if (offset < 0 || offset % plan.interval || (plan.count && offset >= plan.count)) return null
  const due = month+'-'+String(Math.min(day,daysIn(month))).padStart(2,'0')
  const n = offset / plan.interval + 1
  // Spread spare cents over the first payments without rounding the total.
  const cents = plan.count ? Math.floor(plan.cents/plan.count) + Number(n <= plan.cents % plan.count) : plan.cents
  return { plan, due, cents, n }
}

export function monthlyPayments(state, month) {
  const paid = new Map(state.links.filter(l=>l.month===month).map(l=>[l.planId,l.expenseId]))
  const byId = new Map(state.expenses.map(r=>[r.id,r]))
  const items = state.plans.map(plan=>occurrence(plan,month)).filter(Boolean)
    .map(item=>({...item, expense:byId.get(paid.get(item.plan.id))}))
    .sort((a,b)=>a.due.localeCompare(b.due) || a.plan.id-b.plan.id)
  return paymentSummary(items)
}

// A payment belongs to its due month even when it was recorded on another date.
export function installmentProgress({plans, links, expenses}) {
  const byId = new Map(expenses.map(row=>[row.id,row]))
  const byPlan = Map.groupBy(links, link=>link.planId)
  const result = new Map()
  for (const plan of plans) {
    if (plan.kind !== 'installments') continue
    const paid = new Map((byPlan.get(plan.id) || []).map(link=>[link.month, byId.get(link.expenseId)]))
    const start = plan.date.slice(0,7)
    const items = Array.from({length:plan.count}, (_,i)=>{
      const key = shiftMonth(start,i)
      return {...occurrence(plan,key), expense:paid.get(key)}
    })
    result.set(plan.id,paymentSummary(items))
  }
  return result
}

function paymentSummary(items) {
  const pending = items.filter(p=>!p.expense)
  const paidItems = items.filter(p=>p.expense)
  return { items, pending, paidItems, outstanding:sum(pending), paid:sum(paidItems.map(p=>p.expense)) }
}
