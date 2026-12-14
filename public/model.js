export const categories = [
  'Comida', 'Transporte', 'Hogar', 'Compras', 'Ocio', 'Servicios',
  'Salud', 'Educación', 'Otros'
]
export const methods = ['Débito', 'Crédito', 'Efectivo', 'Transferencia', 'Billetera virtual', 'Otro']

export function parseAmount(value) {
  // Accept Argentine grouping and decimal commas, plus an ungrouped decimal point.
  const raw = value.trim()
  const grouped = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(raw)
  const basic = grouped ? raw.replaceAll('.', '') : raw
  if (!/^\d+([.,]\d{1,2})?$/.test(basic)) return NaN
  const [whole, fraction = ''] = basic.split(/[.,]/)
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

export function amountError(cents) {
  return Number.isSafeInteger(cents) && cents > 0 && cents <= 99999999999
    ? '' : 'Ingresá un monto entre $ 0,01 y $ 999.999.999,99.'
}

export function validate(row) {
  if (!row || typeof row.title !== 'string' || !row.title.trim() || row.title.length > 80)
    return 'Escribí un concepto de hasta 80 caracteres.'
  const error = amountError(row.cents)
  if (error) return error
  if (typeof row.date !== 'string' || !/^(19|20)\d\d-\d\d-\d\d$/.test(row.date)
    || isNaN(Date.parse(row.date)) || new Date(row.date).toISOString().slice(0, 10) !== row.date)
    return 'Revisá la fecha del gasto.'
  if (!categories.includes(row.category) || !methods.includes(row.method))
    return 'Elegí una categoría y un medio de pago.'
  return ''
}

export const sum = rows => rows.reduce((total, row) => total + row.cents, 0)
export function breakdown(rows) {
  return categories.map((name, index) => {
    const matches = rows.filter(row => row.category === name)
    return { name, index, total: sum(matches), count: matches.length }
  }).filter(item => item.count).sort((a, b) => b.total - a.total)
}

export function dateKey(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}

export function shiftMonth(month, delta) {
  const d = new Date(month + '-01T12:00:00')
  d.setMonth(d.getMonth() + delta)
  return dateKey(d).slice(0, 7)
}

export function daysIn(month) {
  return new Date(Number(month.slice(0,4)), Number(month.slice(5)), 0).getDate()
}

export function timeline(rows, month) {
  const days = Array.from({ length: daysIn(month) }, (_, i) => ({
    date: month + '-' + String(i + 1).padStart(2, '0'), total: 0, count: 0
  }))
  for (const row of rows) {
    if (row.date.slice(0, 7) !== month) continue
    const day = days[Number(row.date.slice(-2)) - 1]
    day.total += row.cents
    day.count++
  }
  let cumulative = 0
  for (const day of days) {
    cumulative += day.total
    day.cumulative = cumulative
  }
  return days
}

export function budgetStatus(limit, spent, month, today = dateKey()) {
  const now = today.slice(0, 7)
  const days = month < now ? 0 : daysIn(month) - (month === now ? Number(today.slice(-2)) - 1 : 0)
  const balance = limit - spent
  return {
    balance, days,
    perDay: days && balance > 0 ? Math.floor(balance / days) : 0,
    progress: spent / limit * 100
  }
}

// Input is sorted by date and then by insertion order, newest first.
export function recentExpenses(rows, count = 3) {
  const seen = new Set(), recent = []
  for (const row of rows) {
    const key = row.title.trim().toLocaleLowerCase('es-AR')
    if (seen.has(key)) continue
    seen.add(key)
    recent.push(row)
    if (recent.length === count) break
  }
  return recent
}

export function csv(rows) {
  const field = x => '"' + String(x).replaceAll('"', '""') + '"'
  const lines = rows.map(r => [
    r.date, /^[\s]*[=+@-]/.test(r.title) ? "'" + r.title : r.title,
    r.category, r.method, (r.cents / 100).toFixed(2).replace('.', ',')
  ].map(field).join(';'))
  return '\uFEFFFecha;Concepto;Categoría;Medio de pago;Monto ARS\r\n' + lines.join('\r\n')
}
