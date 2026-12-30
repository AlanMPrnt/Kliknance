export const categories = [
  'Comida', 'Transporte', 'Hogar', 'Compras', 'Ocio', 'Servicios',
  'Salud', 'Educación', 'Otros'
]
export const methods = ['Débito', 'Crédito', 'Efectivo', 'Transferencia', 'Billetera virtual', 'Otro']

export const catalog = { category:categories, method:methods }

export function catalogError(lists,kind,previous,name) {
  if (!['category','method'].includes(kind)) return 'Lista desconocida.'
  const list = lists[kind]
  if (previous !== undefined && !list.includes(previous)) return 'La lista cambió. Actualizá la página.'
  if (typeof name !== 'string' || !name || name.length>36 || name!==name.trim() ||
    /[\p{Cc}\p{Cf}]/u.test(name) || !/^[\p{L}\p{N}]/u.test(name))
    return 'Usá entre 1 y 36 caracteres y empezá con una letra o un número.'
  if (list.some(n=>n!==previous && n.localeCompare(name,'es-AR',{sensitivity:'base'})===0))
    return 'Ya hay una opción con ese nombre.'
  return ''
}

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

export function amountFilter(mode, first = '', second = '') {
  if (!mode) return null
  function read(value, field) {
    const cents = parseAmount(value)
    const error = amountError(cents)
    if (error) throw new Error(field + ' · ' + error)
    return cents
  }
  const value = read(first, mode === 'range' ? 'Desde' : 'Monto')
  if (mode === 'exact') return {mode, min:value, max:value}
  if (mode === 'min') return {mode, min:value}
  if (mode === 'max') return {mode, max:value}
  if (mode !== 'range') throw new Error('Elegí cómo filtrar el monto.')
  const max = read(second, 'Hasta')
  if (value > max) throw new Error('El monto mínimo no puede superar al máximo.')
  return {mode, min:value, max}
}

export function matchesAmount(cents, bounds) {
  return !bounds || ((bounds.min == null || cents >= bounds.min)
    && (bounds.max == null || cents <= bounds.max))
}

export function currencyOf(row) {
  return row.currency === undefined ? 'ARS' : row.currency
}

export function inCurrency(rows, currency) {
  return rows.filter(row => currencyOf(row) === currency)
}

export function validate(row, lists=catalog) {
  if (!row || typeof row.title !== 'string' || !row.title.trim() || row.title.length > 80)
    return 'Escribí un concepto de hasta 80 caracteres.'
  if (!['ARS','USD'].includes(currencyOf(row))) return 'Elegí ARS o USD.'
  const error = amountError(row.cents)
  if (error) return error
  if (typeof row.date !== 'string' || !/^(19|20)\d\d-\d\d-\d\d$/.test(row.date)
    || isNaN(Date.parse(row.date)) || new Date(row.date).toISOString().slice(0, 10) !== row.date)
    return 'Revisá la fecha del gasto.'
  if (!lists.category.includes(row.category) || !lists.method.includes(row.method))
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
  const currency = rows.length ? currencyOf(rows[0]) : 'ARS'
  if (rows.some(r=>currencyOf(r)!==currency)) throw new Error('Exportá una moneda por vez.')
  const field = x => '"' + String(x).replaceAll('"', '""') + '"'
  const lines = rows.map(r => [
    r.date, /^[\s]*[=+@-]/.test(r.title) ? "'" + r.title : r.title,
    r.category, r.method, (r.cents / 100).toFixed(2).replace('.', ',')
  ].map(field).join(';'))
  return '\uFEFFFecha;Concepto;Categoría;Medio de pago;Monto ' + currency + '\r\n' + lines.join('\r\n')
}

// Compare like periods during the current month, and whole months after closing.
export function compareMonths(rows, month, reference, today = dateKey(), full = false, currency = 'ARS') {
  rows = inCurrency(rows,currency)
  const current = today.slice(0,7)
  const partial = !full && month === current
  const cutoff = partial ? Math.min(Number(today.slice(-2)),daysIn(reference)) : null
  function period(key) {
    const days = cutoff ?? daysIn(key)
    const end = key + '-' + String(days).padStart(2,'0')
    const items = rows.filter(r => r.date.startsWith(key) && r.date <= end)
    return { key, days, items, total: sum(items), series: timeline(items,key).slice(0,days) }
  }
  const a = period(month), b = period(reference)
  const ready = a.items.length > 0 && b.items.length > 0
  const parts = categories.map((name,index)=>{
    const left = a.items.filter(r=>r.category === name)
    const right = b.items.filter(r=>r.category === name)
    const amount = sum(left), before = sum(right)
    return { name, index, left, right, amount, before, diff:amount-before }
  }).filter(p=>p.amount || p.before).sort((p,q)=>Math.abs(q.diff)-Math.abs(p.diff) || q.amount-p.amount)
  return { a, b, currency, partial, ready, parts, delta: ready ? a.total-b.total : null }
}

export function comparisonCSV(report) {
  const format = n => (n / 100).toFixed(2).replace('.',',')
  const label = p => p.key + ' (1-' + p.days + ')'
  const {a,b,parts,delta} = report
  if (!report.ready) return ''
  const lines = parts.map(p=>['"'+p.name.replaceAll('"','""')+'"',format(p.amount),format(p.before),format(p.diff)])
  return '\uFEFF' + [
    ['Categoría',label(a)+' '+report.currency,label(b)+' '+report.currency,'Diferencia '+report.currency],
    ...lines, ['Total',format(a.total),format(b.total),format(delta)]
  ].map(row=>row.join(';')).join('\r\n')
}
