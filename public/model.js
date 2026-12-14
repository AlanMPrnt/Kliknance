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

export function validate(row) {
  if (!row || typeof row.title !== 'string' || !row.title.trim() || row.title.length > 80)
    return 'Escribí un concepto de hasta 80 caracteres.'
  if (!Number.isSafeInteger(row.cents) || row.cents < 1 || row.cents > 99999999999)
    return 'Ingresá un monto entre $ 0,01 y $ 999.999.999,99.'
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

export function csv(rows) {
  const field = x => '"' + String(x).replaceAll('"', '""') + '"'
  const lines = rows.map(r => [
    r.date, /^[\s]*[=+@-]/.test(r.title) ? "'" + r.title : r.title,
    r.category, r.method, (r.cents / 100).toFixed(2).replace('.', ',')
  ].map(field).join(';'))
  return '\uFEFFFecha;Concepto;Categoría;Medio de pago;Monto ARS\r\n' + lines.join('\r\n')
}
