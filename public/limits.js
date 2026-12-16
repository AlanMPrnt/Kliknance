import { categories, amountError, budgetStatus, sum } from './model.js'

export function validateCaps(caps) {
  if (!caps || typeof caps !== 'object' || Array.isArray(caps)) return 'Revisá los límites.'
  for (const [name,cents] of Object.entries(caps)) {
    if (!categories.includes(name)) return 'Categoría inválida.'
    const error = amountError(cents)
    if (error) return name + ' · ' + error
  }
  return ''
}

export function spending(rows,pending,limit) {
  const spent = sum(rows), reserved = sum(pending), used = spent + reserved
  return { spent,reserved,used,limit,balance:limit ? limit-used : null }
}

export function projection(rows,pending,limit,month,today) {
  const status = spending(rows,pending,limit)
  return { ...budgetStatus(limit,status.used,month,today), ...status }
}

export function byCategory(rows,pending,caps) {
  return categories.map((name,index)=>{
    const expenses = rows.filter(r=>r.category===name)
    const dues = pending.filter(p=>p.plan.category===name)
    return { name,index,expenses,dues,...spending(expenses,dues,caps[name]) }
  }).sort((a,b)=>Number(b.balance<0)-Number(a.balance<0) || b.used-a.used)
}

// Replace the original entry even when editing its month or category.
export function previewRoom(rows, pending, limit, caps, item, id, payment) {
  const key = item.date.slice(0,7)
  const draft = rows.filter(r=>(!id || r.id!==id) && r.date.startsWith(key))
  draft.push(item)
  // Match the exact due date so a late payment doesn't remove this month's installment.
  const remaining = payment ? pending.filter(p=>p.plan.id!==payment.plan.id || p.due!==payment.due) : pending
  const part = byCategory(draft,remaining,caps).find(p=>p.name===item.category)
  return {month:spending(draft,remaining,limit).balance,category:part.balance}
}
