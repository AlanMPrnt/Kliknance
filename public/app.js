import { paymentTools } from './payments.js'
import { catalog, catalogError, currencyOf, inCurrency, categories, methods, parseAmount, amountFilter, matchesAmount, validate, sum, breakdown, dateKey, shiftMonth, csv, amountError, budgetStatus, timeline, recentExpenses, daysIn, compareMonths, comparisonCSV } from './model.js'
import { paint } from './landscape.js'
import { icon } from './icons.js'
import { example } from './demo.js'

const $ = selector => document.querySelector(selector)
const modal = $('#modal')
const canvas = $('canvas')
const demo = new URLSearchParams(location.search).has('demo')
const allMonths = 'Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre'.split(' ')
const currentMonth = () => dateKey().slice(0, 7)
const emptyFilters = () => ({ q: '', category: '', method: '', date: '', amount: null })
let currency = 'ARS'
let rows = [], month = currentMonth(), filters = emptyFilters()
let budgets = new Map(), cumulative = false
let reference, fullMonths = false
let dark = localStorage.theme === 'dark'
let hidden = localStorage.hideAmounts === 'yes'
let search = false, busy = false, timer
const esc = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const normalize = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const fmt = new Intl.NumberFormat('es-AR',{minimumFractionDigits:2, maximumFractionDigits:2})
const money = cents => hidden ? '•••••' : (currency === 'USD' ? 'US$ ' : '$ ') + fmt.format(cents/100)
const compact = cents => money(cents).replace(/,00$/, '')
const page = () => ['calendario','categorias','comparar','pagos'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'resumen'
const entries = (unit=currency) => inCurrency(rows,unit).filter(r => r.date.startsWith(month))
const visible = r => (!filters.category || r.category === filters.category)
  && (!filters.method || r.method === filters.method) && (!filters.date || r.date === filters.date)
  && matchesAmount(r.cents, filters.amount)
  && normalize(r.title).includes(normalize(filters.q.trim()))
const matches = () => entries().filter(visible)
const lastDay = () => daysIn(month)
const monthName = (key = month) => allMonths[Number(key.slice(5))-1] + ' ' + key.slice(0,4)
const plural = n => n === 1 ? '1 gasto' : n + ' gastos'
const buttons = (act, label, symbol) =>
  `<button class="plain" data-act="${act}" title="${label}" aria-label="${label}">${icon(symbol)}</button>`
const tile = i => `<span class="tile c${i%9}">${icon(i>8?8:i,21)}</span>`
const options = (items, selected) => items.map(s => `<option ${s === selected ? 'selected' : ''}>${esc(s)}</option>`).join('')
function dayName(date) {
  const d = new Date(date + 'T12:00:00')
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate()-1)
  const label = date === dateKey() ? 'Hoy' : date === dateKey(yesterday) ? 'Ayer' :
    d.toLocaleDateString('es-AR', {weekday:'long'})
  return label[0].toUpperCase() + label.slice(1) + ', ' + d.getDate() + ' de ' + allMonths[d.getMonth()].toLowerCase()
}
function notice(text) {
  clearTimeout(timer)
  $('#message').textContent = text
  timer = setTimeout(() => $('#message').textContent = '', 2800)
}
function theme() {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  $('#theme').innerHTML = icon(dark ? 'sun' : 'moon', 21)
  $('#theme').title = dark ? 'Modo claro' : 'Modo oscuro'
  $('#theme').setAttribute('aria-label', $('#theme').title)
  paint(canvas, dark)
}
function setMonth(value) {
  if (value < '1900-01' || value > '2099-12') return
  if (value !== month) {
    reference = undefined
    fullMonths = false
  }
  month = value
  filters = emptyFilters()
  search = false
  render()
}
function render() {
  if (page() === 'pagos') currency = 'ARS'
  const data = entries(), total = sum(data)
  const days = month === currentMonth() ? new Date().getDate() : lastDay()
  $('nav').querySelectorAll('a').forEach(a => {
    if (a.hash === '#' + page()) a.setAttribute('aria-current','page')
    else a.removeAttribute('aria-current')
  })
  $('#month').textContent = monthName()
  $('[data-act="prev"]').disabled = month === '1900-01'
  $('[data-act="next"]').disabled = month === '2099-12'
  $('#privacy').innerHTML = icon(hidden ? 'hidden' : 'eye',17)
  $('#privacy').title = hidden ? 'Mostrar importes' : 'Ocultar importes'
  $('#privacy').setAttribute('aria-label', $('#privacy').title)
  const [whole, fraction] = money(total).replace('US$', '$').split(',')
  $('#total').innerHTML = `<strong>${whole}</strong>${fraction ? '<small>,'+fraction+'</small>' : ''}<b>${currency}</b>`
  const other = currency === 'ARS' ? 'USD' : 'ARS'
  const alternate = $('#otherCurrency')
  alternate.innerHTML = other+' · '+(hidden?'•••••':fmt.format(sum(entries(other))/100))+' '+icon('arrow',15)
  alternate.setAttribute('aria-label','Ver gastos en '+other+' · '+alternate.textContent)
  $('#total').classList.toggle('long',whole.length > 10)
  $('#facts').innerHTML = plural(data.length) + (data.length ? ' <span>·</span> ' + compact(Math.round(total/days)) + ' por día' : ' registrados')
  $('#status').innerHTML = demo ? 'Vista de ejemplo' : 'Datos locales &nbsp; · &nbsp; <a href="/?demo">Ver ejemplo</a>'
  if (page() === 'pagos') {
    $('#view').innerHTML = payments.view()
    return
  }
  if (page() === 'comparar') {
    const report = getReport()
    $('#view').innerHTML = comparison(report)
    if ($('#reference')) $('#reference').onchange = e => {
      reference = e.target.value
      render()
      $('#reference').focus()
    }
    if (report?.ready && !hidden) bindComparison(report)
    return
  }
  $('#view').innerHTML = page() === 'calendario' ? calendar(data) : page() === 'categorias' ?
    categoryPage(data) : overview(data)
  bindChart()
  if ($('#search')) {
    $('#search').addEventListener('input', e => {
      filters.q = e.target.value
      $('#results').innerHTML = results()
    })
    $('#search').addEventListener('keydown', e => {
      if (e.key === 'Escape') actions.search()
    })
  }
}

function referenceMonths() {
  const previous = shiftMonth(month,-1)
  const history = new Set(inCurrency(rows,currency).map(r=>r.date.slice(0,7)).filter(key=>key < month))
  if (previous >= '1900-01') history.add(previous)
  return [...history].sort().reverse()
}

function getReport() {
  const choices = referenceMonths()
  if (!choices.includes(reference)) reference = choices[0]
  if (!reference) return null
  return compareMonths(rows,month,reference,dateKey(),fullMonths,currency)
}

function formatDelta(n) {
  if (hidden) return money(0)
  return (n > 0 ? '+' : n < 0 ? '−' : '') + compact(Math.abs(n))
}

function changePct(n, base) {
  if (!base) return 'Sin base'
  if (!n) return 'Sin cambios'
  const ratio = Math.abs(n) / base * 100
  const amount = ratio < .1 ? '<0,1' : ratio.toLocaleString('es-AR',{maximumFractionDigits:1})
  return amount + '% ' + (n>0 ? 'más' : 'menos')
}

function comparisonChart(a,b) {
  const span = Math.max(a.days,b.days)
  const max = Math.max(a.total,b.total)
  const x = i => (1000*i/span).toFixed(2)
  const y = value => (150 - value*145/max).toFixed(2)
  const curve = p => 'M0 150' + p.series.map((d,i) =>
    ' H'+x(i+.5)+' V'+y(d.cumulative)+' H'+x(i+1)).join('')
  const labels = Array.from({length:span},(_,i)=>i+1)
    .filter(i=>i===1 || i===span || (i%5===0 && span-i>2))
    .map(i=>`<span style="left:${i*100/span}%">${i}</span>`).join('')
  return `<div class="curves">
    <div class="keyRow">
      ${[a,b].map((p,i)=>`<div><span class="key k${i}">${monthName(p.key)}</span><b id="value${i}">${compact(p.total)}</b></div>`).join('')}
      <small id="readDay">Acumulado</small>
    </div>
    <div class="lines">
      <svg viewBox="0 0 1000 156" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
          <stop stop-color="var(--accent)" stop-opacity=".15"/><stop offset="100%" stop-color="var(--accent)" stop-opacity=".015"/>
        </linearGradient></defs>
        <path d="${curve(a)} L${x(a.days)} 150 Z" fill="url(#wash)"/>
        <path class="line previous" d="${curve(b)}"/>
        <path class="line" d="${curve(a)}"/>
      </svg>
      <div class="dates">${labels}</div>
      <i id="guide" hidden></i>
      <input type="range" aria-label="Gasto acumulado por día" min="1" max="${span}" value="${span}" id="scrub">
    </div>
  </div>`
}

function bindComparison({a,b}) {
  const slider = $('#scrub')
  if (!slider) return
  const guide = $('#guide')
  const update = day => {
    const amounts = [a,b].map((p,i)=>{
      const value = !day ? compact(p.total) : day > p.days ? '—' : compact(p.series[day-1].cumulative)
      $('#value'+i).textContent = value
      return monthName(p.key) + ' ' + value
    })
    guide.hidden = !day
    if (day) guide.style.left = 100*day/Number(slider.max)+'%'
    $('#readDay').textContent = day ? 'Día '+day : 'Acumulado'
    slider.setAttribute('aria-valuetext', (day ? 'Día '+day : 'Totales')+', '+amounts.join(', '))
  }
  slider.onpointermove = e=>{
    if (e.pointerType !== 'mouse') return
    const box = slider.getBoundingClientRect()
    slider.value = Math.ceil((e.clientX-box.left)*Number(slider.max)/box.width)
    update(Number(slider.value))
  }
  slider.oninput = slider.onfocus = () => update(Number(slider.value))
  slider.onpointerleave = slider.onblur = () => update(null)
  update(null)
}

function categoryDetails(part,a,b) {
  const group = (period,list) => `<div><h4>${monthName(period.key)} · ${plural(list.length)}</h4>
    ${list.length ? list.map(row=>`<button data-act="edit" data-value="${row.id}">
      <small>${row.date.slice(8)}/${row.date.slice(5,7)}</small><span>${esc(row.title)}</span><b>${compact(row.cents)}</b>
    </button>`).join('') : '<p>Sin movimientos en este período.</p>'}</div>`
  return `<details id="detail-${part.index}">
    <summary>
      <span>${tile(part.index)}${esc(part.name)}</span>
      <span data-month="${monthName(a.key).slice(0,3)}">${compact(part.amount)}</span>
      <span data-month="${monthName(b.key).slice(0,3)}">${compact(part.before)}</span>
      <span class="${part.diff > 0 ? 'more' : part.diff < 0 ? 'less' : ''}">${formatDelta(part.diff)}</span>${icon('next',16)}
    </summary>
    <div class="paired">${group(a,part.left)}${group(b,part.right)}</div>
  </details>`
}

function comparison(report) {
  const controls = month === currentMonth() ? `<div class="switch" role="group" aria-label="Período">
    <button data-act="aligned" aria-pressed="${!fullMonths}">Mismos días</button>
    <button data-act="whole" aria-pressed="${fullMonths}">Mes completo</button>
  </div>` : ''
  const picker = report ? `<select id="reference" aria-label="Mes de referencia">
    ${referenceMonths().map(key=>`<option value="${key}" ${key===reference?'selected':''}>${monthName(key)}</option>`).join('')}
  </select>` : ''
  const heading = `<div class="compareHead">
    <h2>Comparar ${picker ? 'con' : ''}</h2>${picker}${controls}
    ${report?.ready && !hidden ? buttons('reportCSV','Exportar comparación','download') : ''}
  </div>`
  if (!report) return heading+'<p class="periodNote">Elegí un mes posterior a enero de 1900.</p>'
  const {a,b,partial,ready,parts,delta} = report
  const note = partial ? (a.days === 1 ? 'Solo el día 1 de ambos meses.' : 'Del 1 al '+a.days+' de ambos meses.')
    : 'Meses completos, con todos los gastos registrados.'
  const intro = heading + `<p class="periodNote">${note} Importes en pesos, sin ajustar por inflación.</p>`
  if (hidden) return intro + '<div class="empty"><button class="text" data-act="reveal">'+icon('eye')+' Mostrar importes para comparar</button></div>'
  if (!ready) {
    const missing = !a.items.length ? a : b
    const title = !a.items.length && !b.items.length ? 'Necesitás gastos en los dos períodos' :
      'Sin gastos en '+monthName(missing.key).toLowerCase()+' para estos días'
    const demoLink = !demo ? '<a href="/?demo#comparar">Probar con datos de ejemplo</a>' : ''
    return intro + `<div class="empty">
      ${icon('chart',32)}<h3>${title}</h3>
      <p>Con gastos en ambos períodos vas a ver la diferencia por categoría.</p>
      <button class="text" data-act="new" data-value="${missing.key===currentMonth()?dateKey():missing.key+'-01'}">${icon('plus')} Cargar en ${monthName(missing.key).toLowerCase()}</button>
      ${demoLink}
    </div>`
  }
  const drivers = [parts.find(p=>p.diff>0),parts.find(p=>p.diff<0)].filter(Boolean)
  return intro + `<div class="compareGrid">
    ${comparisonChart(a,b)}
    <section class="delta">
      <h3>Diferencia total</h3>
      <strong class="${delta>0?'more':delta<0?'less':''}">${formatDelta(delta)}</strong>
      <p>${delta ? changePct(delta,b.total)+' que en '+monthName(b.key).toLowerCase() : 'Mismo gasto en ambos períodos'}</p>
      ${drivers.map(p=>`<button data-act="detail" data-value="${p.index}">
        <span>${p.diff>0?'Mayor suba':'Mayor baja'} · ${esc(p.name)}</span><b>${formatDelta(p.diff)}</b>${icon('next',15)}</button>`).join('')}
    </section>
  </div>
  <section class="changes">
    <h2>Cambios por categoría</h2>
    <div class="compareLabels"><span>Categoría</span><span>${monthName(a.key)}</span><span>${monthName(b.key)}</span><span>Diferencia</span></div>
    ${parts.map(part=>categoryDetails(part,a,b)).join('')}
  </section>`
}

function budgetPanel(spent) {
  const limit = budgets.get(month)
  if (!limit) {
    return `<section class="budget">
      <h2>Presupuesto</h2>
      <p>Elegí un límite para ver cuánto te queda por día.</p>
      <button class="text" data-act="budget">${icon('target',18)} Definir límite mensual</button>
    </section>`
  }
  const {balance, progress, perDay, days} = budgetStatus(limit, spent, month)
  let message = 'El mes terminó'
  if (balance < 0) message = 'Superaste el límite mensual'
  else if (!balance) message = 'Alcanzaste el límite mensual'
  else if (days) message = compact(perDay) + ' por día · ' + days + (days === 1 ? ' día restante' : ' días restantes')
  return `<section class="budget ${balance < 0 ? 'over' : ''}">
    <div class="heading"><h2>Presupuesto</h2>${buttons('budget','Editar presupuesto','edit')}</div>
    <div class="balance"><strong>${compact(Math.abs(balance))}</strong> ${balance < 0 ? 'de exceso' : days ? 'disponibles' : 'sin gastar'}</div>
    <div class="gauge" aria-hidden="true"><i style="width:${hidden ? 0 : Math.min(100, progress)}%"></i></div>
    <div class="limit"><span>${hidden ? '' : progress.toLocaleString('es-AR',{maximumFractionDigits:1})+'% usado'}</span><span>Límite ${compact(limit)}</span></div>
    <p>${message}</p>
  </section>`
}

async function updateBudget(cents) {
  if (demo) {
    if (cents) budgets.set(month,cents)
    else budgets.delete(month)
  } else {
    const result = await api(cents ? 'PUT' : 'DELETE',month,cents ? { cents } : undefined,'budgets')
    budgets = new Map(result.map(b=>[b.month,b.cents]))
  }
  render()
  notice(cents ? 'Presupuesto guardado' : 'Límite eliminado')
}

function budgetForm() {
  const limit = budgets.get(month)
  const previous = budgets.get(shiftMonth(month,-1))
  dialog('Presupuesto mensual', `
    <label>Límite para ${monthName().toLowerCase()}
      <div class="amount"><span>$</span><input name="amount" aria-label="Presupuesto en ARS" required autofocus inputmode="decimal"
        maxlength="18" autocomplete="off" value="${limit ? fmt.format(limit/100) : ''}" placeholder="0,00"></div>
    </label>
    ${previous ? '<button type="button" class="text" data-act="previousLimit">Usar el límite anterior · '+compact(previous)+'</button>' : ''}
    <p class="formNote">Solo se aplica a este mes. Si lo superás, podés seguir registrando gastos.</p>
    ${limit ? '<button type="button" class="danger" data-act="dropBudget">'+icon('trash',16)+' Quitar límite</button>' : ''}
    `, 'Guardar límite', async form => {
      const cents = parseAmount(form.amount)
      const error = amountError(cents)
      if (error) throw new Error(error)
      await updateBudget(cents)
    })
}

function activity(data) {
  const series = timeline(data,month)
  const peak = series.reduce((a,b)=>b.total > a.total ? b : a)
  const end = series.findLast(d=>d.total)
  const today = dateKey()
  const key = cumulative ? 'cumulative' : 'total'
  const max = cumulative ? end.cumulative : peak.total
  const initial = cumulative ? end : peak
  const marks = [1, 5, 10, 15, 20, 25, series.length]
  const bars = series.map((d,i)=>{
    const projected = d.date > today && d.date > end.date
    const height = projected ? 0 : 100 * d[key] / max
    const label = dayName(d.date) + ' · ' + (projected ? 'Sin registros' : compact(d[key]) + (cumulative ? ' acumulados' : ''))
    const active = d.date === filters.date || (!filters.date && d === initial)
    return `<button class="column ${active ? 'selected' : ''} ${height ? '' : 'emptyBar'}"
      data-act="${d.count ? 'day' : 'new'}" data-value="${d.date}" data-info="${label}"
      aria-label="${label} · ${d.count ? 'Ver gastos' : 'Nuevo gasto'}">
      <i style="height:${height}%"></i><span>${marks.includes(i+1) ? i+1 : ''}</span></button>`
  }).join('')
  return `<section class="activity">
    <div class="heading"><h2>Actividad</h2>
      <div class="switch" role="group" aria-label="Vista del gráfico">
        <button data-act="daily" aria-pressed="${!cumulative}">Diario</button>
        <button data-act="cumulative" aria-pressed="${cumulative}">Acumulado</button>
      </div>
    </div>
    <p id="reading">${cumulative ? 'Hasta el ' : 'Máximo el '}${Number(initial.date.slice(-2))} de ${allMonths[Number(month.slice(5))-1].toLowerCase()} · <b>${compact(initial[key])}</b></p>
    <div class="plot">${bars}</div>
  </section>`
}

function bindChart() {
  const plot = $('.plot')
  if (!plot) return
  const reading = $('#reading')
  const original = reading.innerHTML
  const showValue = e => {
    const button = e.target.closest('.column')
    if (button) reading.textContent = button.dataset.info
  }
  const reset = () => { reading.innerHTML = original }
  plot.addEventListener('pointerover',showValue)
  plot.addEventListener('focusin',showValue)
  plot.addEventListener('pointerleave',reset)
  plot.addEventListener('focusout',reset)
}

function overview(data) {
  const active = [filters.category, filters.method, filters.date && dayName(filters.date),
    amountLabel(filters.amount)].filter(Boolean).map(esc).join(' · ')
  return `<div class="overview ${currency==='USD'?'dollars':''}">
    <div class="ledger">
      ${data.length && !hidden ? activity(data) : ''}
      <section class="movements">
        <div class="heading">
          <h2>Movimientos</h2>
          <div class="actions">
            ${buttons('search', 'Buscar gasto',search ? 'close' : 'search')}
            ${buttons('filters','Filtrar gastos','filter')}
            ${buttons('export','Exportar a CSV','download')}
          </div>
        </div>
        ${search ? '<input id="search" type="search" placeholder="Buscar por concepto…" aria-label="Buscar por concepto" value="'+esc(filters.q)+'">' : ''}
        ${active ? `<button class="chip" data-act="clear" aria-label="Limpiar filtros · ${active}">${active} ${icon('close',15)}</button>` : ''}
        <div id="results">${results()}</div>
      </section>
    </div>
    ${currency==='ARS'?`<div class="sideBudget">${budgetPanel(sum(data))}${payments.overview()}</div>`:''}
    ${data.length ? `<aside>
      <div class="heading"><h2>Por categoría</h2><a class="plain" title="Ver categorías" aria-label="Ver categorías" href="#categorias">${icon('arrow')}</a></div>
      ${distribution(data)}
    </aside>` : ''}
  </div>`
}

function results() {
  const filtered = matches()
  if (!filtered.length) {
    if (Object.values(filters).some(Boolean)) return `<div class="empty">No hay gastos con esos filtros.<button class="text" data-act="clear">Limpiar filtros</button></div>`
    return `<div class="empty">
      <span class="ticket">${icon('receipt',32)}</span>
      <h3>${rows.length ? 'Este mes todavía no tiene gastos' : 'Todavía no registraste gastos'}</h3>
      <button class="text" data-act="new">${icon('plus',17)} Registrar gasto</button>
      ${!demo && !rows.length ? '<a href="/?demo">Explorar con datos de ejemplo</a>' : ''}
    </div>`
  }
  const header = Object.values(filters).some(Boolean)
    ? `<div class="subtotal">${plural(filtered.length)} · ${money(sum(filtered))}</div>` : ''
  return header + Object.entries(Object.groupBy(filtered, row => row.date)).map(([date, items]) =>
    `<section class="day"><h3>${dayName(date)} ${items.length > 1 ? '<span>'+compact(sum(items))+'</span>' : ''}</h3>
      ${items.map(r => `<button class="entry" data-act="edit" data-value="${r.id}">
        ${tile(categories.indexOf(r.category))}
        <span class="concept"><strong>${esc(r.title)}</strong><small>${esc(r.category)} &nbsp;·&nbsp; ${esc(r.method)}</small></span>
        <b>${money(r.cents)}</b>${icon('more',18)}
      </button>`).join('')}
    </section>`).join('')
}

function distribution(data) {
  const parts = breakdown(data), total = sum(data)
  let ticks = '', index = 0, limit = parts[0]?.total || 0
  for (let i = 0; i < 100; i++) {
    while ((i+.5)*total/100 > limit && index < parts.length-1) limit += parts[++index].total
    ticks += `<path class="c${parts.length?parts[index].index%9:'x'}" d="M100 6v21" transform="rotate(${i*3.6} 100 100)"/>`
  }
  return `<div class="ring">
    <svg viewBox="0 0 200 200" aria-hidden="true">${ticks}</svg>
    <div><strong>${parts.length}</strong>${parts.length === 1 ? 'Categoría' : 'Categorías'}</div>
  </div>` + (parts.length ? parts.map(p =>
    `<button class="legend c${p.index%9}" data-act="category" data-value="${esc(p.name)}">
       <i></i><span>${esc(p.name)}</span><b>${compact(p.total)}</b><small>${Math.round(100*p.total/total)}%</small>
     </button>`).join('') : '<p class="muted">Acá vas a ver cómo se reparten tus gastos.</p>')
}

function categoryPage(data) {
  const parts = breakdown(data), total = sum(data)
  const edit = (kind,name) => `<button class="plain" data-act="editLabel" data-value="${kind}:${esc(name)}"
    title="Editar ${esc(name)}" aria-label="Editar ${esc(name)}">${icon('edit',16)}</button>`
  const add = (kind,label) => `<button class="text" data-act="addLabel" data-value="${kind}">${icon('plus',16)}${label}</button>`
  const unused = categories.map((name,index)=>({name,index,total:0,count:0})).filter(c=>!parts.some(p=>p.name===c.name))
  return `<div class="catalogGrid"><section>
    <div class="heading"><h2>Categorías</h2>${add('category','Nueva categoría')}</div>
    ${[...parts,...unused].map(p=>`<div class="catalogRow">
      <button class="category c${p.index%9}" data-act="${p.count ? 'category' : 'newCategoryExpense'}" data-value="${esc(p.name)}">
        ${tile(p.index)}<span class="concept"><strong>${esc(p.name)}</strong><small>${plural(p.count)}</small></span>
        <span class="bar"><i style="width:${total ? p.total*100/total : 0}%"></i></span>
        <b>${money(p.total)}</b>
      </button>${edit('category',p.name)}</div>`).join('')}
  </section><section id="methods">
    <div class="heading"><h2>Medios de pago</h2>${add('method','Agregar')}</div>
    ${methods.map(name=>{
      const items = data.filter(r=>r.method===name)
      return `<div class="catalogRow"><button class="category" data-act="${items.length?'method':'newMethodExpense'}" data-value="${esc(name)}">
        <span class="concept"><strong>${esc(name)}</strong><small>${plural(items.length)}</small></span>
        <b>${compact(sum(items))}</b></button>${edit('method',name)}</div>`
    }).join('')}
  </section></div>`
}

function useCatalog(lists) {
  for (const kind of ['category','method']) catalog[kind].splice(0,catalog[kind].length,...lists[kind])
}

const editor = $('#catalogDialog')
function labelForm(kind,previous) {
  const category = kind === 'category'
  const title = category ? (previous?'Editar categoría':'Nueva categoría') : (previous?'Editar medio de pago':'Nuevo medio de pago')
  editor.innerHTML = `<form>
    <div class="heading"><h2 id="catalogTitle">${title}</h2>
      <button type="button" class="plain" aria-label="Cerrar">${icon('close')}</button></div>
    <label>Nombre<input name="label" required maxlength="36" autofocus autocomplete="off"
      placeholder="${category?'Ej. Mascotas':'Ej. Visa del banco'}" value="${esc(previous || '')}"></label>
    <p class="formNote">${previous?'El nombre se actualiza también en tus gastos y planes.':
      category?'Vas a poder usarla en cualquier mes.':'Usá un apodo. Evitá ingresar números de tarjeta o claves.'}</p>
    <p class="danger" role="alert"></p>
    <div class="formActions"><button type="button" class="secondary">Cancelar</button>
    <button class="primary">${previous?'Guardar cambios':'Agregar'}</button></div></form>`
  for (const btn of editor.querySelectorAll('[type=button]')) btn.onclick = ()=>{ if (!busy) editor.close() }
  editor.oncancel = e=>{ if (busy) e.preventDefault() }
  editor.querySelector('form').onsubmit = async e=>{
    e.preventDefault()
    if (busy) return
    const name = e.target.elements.label.value.trim().normalize('NFC')
    busy = true
    try {
      const error = catalogError(catalog,kind,previous,name)
      if (error) throw new Error(error)
      if (demo) {
        const list = catalog[kind]
        if (previous) list[list.indexOf(previous)] = name
        else list.push(name)
      } else {
        useCatalog(await api('POST','',{kind,previous,name},'catalog'))
      }
      if (previous) {
        for (const row of rows) if (row[kind] === previous) row[kind] = name
        payments.rename(kind,previous,name)
        if (filters[kind] === previous) filters[kind] = name
      }
      if (modal.open) {
        const field = modal.querySelector('select[name="'+kind+'"]')
        field.innerHTML = options(catalog[kind],name)
        field.dispatchEvent(new Event('change'))
      }
      editor.close()
      render()
      notice(previous?'Nombre actualizado':category?'Categoría agregada':'Medio de pago agregado')
    } catch (error) {
      editor.querySelector('[role=alert]').textContent = error.message
    } finally { busy = false }
  }
  editor.showModal()
  editor.querySelector('input').select()
}

function calendar(data) {
  const start = (new Date(month+'-01T12:00:00').getDay()+6)%7
  const pending = currency==='ARS' ? Object.groupBy(payments.ledger(month).pending,p=>p.due) : {}
  const map = Object.groupBy(data,r=>r.date)
  const max = Math.max(1,...Object.values(map).map(sum))
  let html = '<div class="heading"><h2>Calendario</h2><span>Elegí un día para ver o cargar gastos</span></div><div class="calendar">'
  html += ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=>'<span>'+d+'</span>').join('')
  html += '<i></i>'.repeat(start)
  for (let i=1;i<=lastDay();i++) {
    const date = month+'-'+String(i).padStart(2,'0')
    const total = sum(map[date] || [])
    const dues = pending[date]?.length
    html += `<button data-act="${dues ? 'dayView' : total ? 'day' : 'new'}" data-value="${date}" class="${date===dateKey() ? 'today' : ''}"
      aria-label="${dayName(date)} · ${total ? money(total) : dues ? 'Sin gastos' : 'Nuevo gasto'}${dues?' · '+dues+' por pagar':''}" style="--heat:${total ? 6+total*24/max : 0}%">
      <span>${i}${dues ? '<i class="dueMark"></i>' : ''}</span>${total ? '<small>'+compact(total)+'</small>' : ''}</button>`
  }
  return html+'</div>' + (Object.keys(pending).length ? '<p class="dueKey"><i class="dueMark"></i> Pago pendiente · Elegí el día para ver el detalle.</p>' : '')
}

function dialog(title, body, save, onSave) {
  modal.innerHTML = `<form>
    <div class="heading"><h2 id="dialogTitle">${title}</h2>
      <button class="plain" type="button" data-act="close" aria-label="Cerrar">${icon('close')}</button>
    </div>${body}
    <p role="alert" id="warning"></p>
    ${save ? '<div class="formActions"><button type="button" class="secondary" data-act="close">Cancelar</button><button class="primary">'+save+'</button></div>' : ''}
  </form>`
  modal.querySelector('form').onsubmit = async e => {
    e.preventDefault()
    if (busy || !onSave) return
    busy = true
    try {
      const keepOpen = await onSave(Object.fromEntries(new FormData(e.target)))
      if (!keepOpen) modal.close()
    } catch (error) {
      $('#warning').textContent = error.message
    } finally {
      busy = false
    }
  }
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
  modal.querySelector('[autofocus]')?.focus()
}

async function api(method='GET', id='', row, collection='expenses') {
  const response = await fetch('/api/' + collection + (id ? '/'+id : ''), {
    method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(row)
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result)
  return result
}

async function change(method, id, row) {
  if (demo) {
    rows = rows.filter(r=>r.id !== id)
    if (row) rows.push({...row,id:id || Math.max(0,...rows.map(r=>r.id))+1})
    rows.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id)
  } else {
    rows = await api(method,id,row)
  }
  if (method === 'DELETE') payments.markDeleted(id)
  if (row && currencyOf(row)!==currency) {
    currency = currencyOf(row)
    if (page()==='pagos') history.pushState(null,'','#resumen')
    filters = emptyFilters()
    search = false
  }
  const targetMonth = row ? row.date.slice(0,7) : month
  if ((page() === 'comparar' && (targetMonth === reference || targetMonth === month)) || (id && page() === 'pagos')) render()
  else if (targetMonth !== month || (row && !visible(row))) setMonth(targetMonth)
  else render()
  notice(method === 'DELETE' ? 'Gasto eliminado' : id ? 'Gasto actualizado' : 'Gasto registrado')
}

function expenseForm(row, preset='', copy=null, category='', method='') {
  const initial = row || copy
  const recent = recentExpenses(inCurrency(rows,currency))
  const shortcuts = !initial && recent.length ? `
    <div class="recents">
      <span>Repetir reciente</span>
      <div>${recent.map(item=>`<button type="button" data-act="repeat" data-value="${item.id}"
        class="c${categories.indexOf(item.category)%9}" title="${esc(item.title)}">${icon(Math.min(8,categories.indexOf(item.category)),15)}<span>${esc(item.title)}</span></button>`).join('')}</div>
    </div>` : ''
  const date = preset.includes('-') ? preset : filters.date || (month === currentMonth() ? dateKey() : month+'-01')
  const unit = initial ? currencyOf(initial) : currency
  const linked = row && payments.linked(row.id)
  dialog(row ? 'Editar gasto' : copy ? 'Repetir gasto' : 'Nuevo gasto', `
    ${shortcuts}
    ${row && payments.linked(row.id) ? '<p class="planHint">Este gasto corresponde a un pago programado.</p>' : ''}
    <div class="moneyFields">
    <label>Monto
      <div class="amount"><span id="symbol">${unit==='USD'?'US$':'$'}</span><input name="amount" aria-label="Monto" autofocus required inputmode="decimal" maxlength="18" autocomplete="off"
        ${row && payments.fixed(row.id)?'readonly':''} value="${initial ? fmt.format(initial.cents/100) : ''}" placeholder="0,00"></div>
    </label>
    <label>Moneda<select name="currency" ${linked?'disabled':''}>${options(['ARS','USD'],unit)}</select></label>
    </div>
    <label>Concepto<input name="title" required maxlength="80" placeholder="Ej. Almuerzo" value="${esc(initial?.title || '')}"></label>
    <div class="pair">
      <label>Categoría<select name="category">${options(categories,initial?.category || category || filters.category)}</select></label>
      <label>Medio de pago<select name="method">${options(methods,initial?.method || method || filters.method)}</select></label>
    </div>
    <div class="pair quickAdd">
      <button class="text" type="button" data-act="addLabel" data-value="category">${icon('plus',14)} Nueva categoría</button>
      <button class="text" type="button" data-act="addLabel" data-value="method">${icon('plus',14)} Nuevo medio</button>
    </div>
    <label>Fecha<input type="date" name="date" required min="1900-01-01" max="2099-12-31" value="${row?.date || date}"></label>
    ${row ? `<div class="rowTools">
      <button class="text" type="button" data-act="copy" data-value="${row.id}">${icon('copy',16)} Repetir gasto</button>
      <button class="danger" type="button" data-act="remove" data-value="${row.id}">${icon('trash',16)} Eliminar gasto</button>
    </div>` : '<label class="again"><input type="checkbox" name="again"> Guardar y cargar otro</label><span role="status" id="saved"></span>'}
    `, row ? 'Guardar cambios' : 'Guardar gasto', async form => {
    const item = {currency:form.currency || 'ARS',title:form.title.trim(),cents:parseAmount(form.amount),method:form.method,category:form.category,date:form.date}
    const error = validate(item)
    if (error) throw new Error(error)
    if (row && payments.linked(row.id) && item.date > dateKey()) throw new Error('La fecha de pago no puede ser futura.')
    await change(row ? 'PUT' : 'POST',row?.id,item)
    if (form.again) {
      expenseForm(null,item.date)
      modal.querySelector('[name="again"]').checked = true
      $('#saved').textContent = 'Gasto guardado. Podés cargar el siguiente.'
      return true
    }
  })
  const unitField = modal.querySelector('[name=currency]')
  unitField.onchange = ()=>{ $('#symbol').textContent = unitField.value==='USD'?'US$':'$' }
  if (copy) modal.querySelector('[name="amount"]').select()
}

function amountLabel(bounds) {
  if (!bounds) return ''
  const {min, max} = bounds
  if (min === max) return money(min)
  if (!min) return 'Hasta ' + money(max)
  if (!max) return 'Desde ' + money(min)
  return money(min) + ' a ' + money(max)
}

function filterForm() {
  const {min, max, mode:selected = ''} = filters.amount || {}
  const formatted = cents => cents ? fmt.format(cents / 100) : ''
  const amounts = `
    <label>Monto en ARS<select name="mode">
      <option value="">Cualquier monto</option>
      <option value="exact">Monto exacto</option>
      <option value="min">Desde</option>
      <option value="max">Hasta</option>
      <option value="range">Entre dos montos</option>
    </select></label>
    <div id="bounds" hidden>
      <label><span id="firstLabel"></span><input name="first" inputmode="decimal" autocomplete="off" value="${formatted(min ?? max)}"></label>
      <label>Hasta<input name="second" inputmode="decimal" autocomplete="off" value="${selected === 'range' ? formatted(max) : ''}"></label>
    </div>`
  dialog('Filtrar movimientos',`
    <label>Categoría<select name="category"><option value="">Todas</option>${options(categories,filters.category)}</select></label>
    <label>Medio de pago<select name="method"><option value="">Todos</option>${options(methods,filters.method)}</select></label>
    <label>Día del mes<input type="date" name="date" min="${month}-01" max="${month}-${lastDay()}" value="${filters.date}"></label>
    ${currency !== 'ARS' ? '' : hidden ? '<p>Mostrá los importes para filtrar por monto.</p>' : amounts}
    <button class="text" type="button" data-act="resetFilters">Limpiar filtros</button>`, 'Aplicar', form=>{
    const amount = amountFilter(form.mode, form.first, form.second)
    filters = {q:filters.q, category:form.category, method:form.method, date:form.date, amount}
    render()
  })
  const mode = modal.querySelector('[name="mode"]')
  if (!mode) return
  mode.value = selected
  mode.onchange = () => {
    const range = mode.value === 'range'
    $('#warning').textContent = ''
    $('#bounds').hidden = !mode.value
    $('#bounds').classList.toggle('pair', range)
    $('#firstLabel').textContent = range ? 'Desde' : mode.selectedOptions[0].textContent
    mode.form.elements.first.disabled = !mode.value
    mode.form.elements.second.disabled = !range
    mode.form.elements.second.parentElement.hidden = !range
  }
  mode.onchange()
}

function drill(key,value) {
  filters = {...emptyFilters(),[key]:value}
  search = false
  if (page() !== 'resumen') history.pushState(null, '', '#resumen')
  render()
  $('.movements').scrollIntoView({block:'start'})
}

function chooseMonth(year) {
  dialog('Elegí un mes', `
    <div class="year">${buttons('backYear','Año anterior','prev')}<strong id="year">${year}</strong>${buttons('nextYear','Año siguiente','next')}</div>
    <div class="monthGrid">${allMonths.map((name,i)=>{
      const key = year+'-'+String(i+1).padStart(2,'0')
      return `<button type="button" class="${key === month ? 'selected' : ''}" data-act="selectMonth" data-value="${key}">${name.slice(0,3)}</button>`
    }).join('')}</div>
    <button type="button" class="text" data-act="selectMonth" data-value="${currentMonth()}">Ir al mes actual</button>`)
}

function downloadCSV(content, name) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}))
  link.download = 'Kliknance-'+name+(demo ? '-ejemplo' : '')+'.csv'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}

const payments = paymentTools({
  api, demo, dialog, notice, render, esc, compact, fmt, options, tile, monthName, setMonth,
  get month() { return month },
  get hidden() { return hidden },
  get rows() { return rows },
  set rows(value) { rows = value }
})

const actions = {
  ...payments.actions,
  switchCurrency:()=>{
    currency = currency==='ARS'?'USD':'ARS'
    if (page()==='pagos') history.pushState(null,'','#resumen')
    setMonth(month)
  },
  addLabel:kind=>labelForm(kind),
  editLabel:value=>labelForm(value.split(':')[0],value.slice(value.indexOf(':')+1)),
  methods:()=>{
    history.pushState(null,'','#categorias')
    render()
    $('#methods button').focus()
    $('#methods').scrollIntoView({block:'start'})
  },
  method:name=>drill('method',name),
  newMethodExpense:name=>expenseForm(null,'',null,'',name),
  newCategoryExpense:name=>expenseForm(null,'',null,name),
  reveal:()=>$('#privacy').click(),
  aligned:()=>{ fullMonths = false; render() },
  whole:()=>{ fullMonths = true; render() },
  detail:index=>{
    const panel = $('#detail-'+index)
    panel.open = true
    panel.querySelector('summary').focus({preventScroll:true})
    panel.scrollIntoView({block:'center'})
  },
  reportCSV:()=>{
    const report = getReport()
    if (report?.ready && !hidden) downloadCSV(comparisonCSV(report),month+'-vs-'+reference+'-'+currency)
  },
  budget:budgetForm,
  previousLimit:()=>{
    modal.querySelector('[name="amount"]').value = fmt.format(budgets.get(shiftMonth(month,-1))/100)
  },
  dropBudget:()=>dialog('¿Quitar límite?', '<p>Se quita el presupuesto de '+monthName().toLowerCase()+'. Tus gastos se conservan.</p>',
    'Quitar límite',()=>updateBudget(null)),
  daily:()=>{ cumulative = false; render() },
  cumulative:()=>{ cumulative = true; render() },
  prev:()=>setMonth(shiftMonth(month,-1)), next:()=>setMonth(shiftMonth(month,1)),
  month:()=>chooseMonth(+month.slice(0,4)),
  backYear:()=>chooseMonth(Math.max(1900,+$('#year').textContent-1)),
  nextYear:()=>chooseMonth(Math.min(2099,+$('#year').textContent+1)),
  selectMonth:value=>{ modal.close(); setMonth(value) },
  new:value=>expenseForm(null,value),
  copy:id=>expenseForm(null, dateKey(), rows.find(r=>r.id === Number(id))),
  repeat:id=>{
    const item = rows.find(r=>r.id === Number(id))
    const fields = modal.querySelector('form').elements
    const replaceAmount = !fields.amount.value || fields.amount.value === fields.amount.dataset.suggested
    fields.title.value = item.title
    fields.category.value = item.category
    fields.method.value = item.method
    if (replaceAmount) {
      fields.amount.value = fmt.format(item.cents/100)
      fields.amount.dataset.suggested = fields.amount.value
    }
    fields.amount.focus()
    fields.amount.select()
  },
  edit:id=>expenseForm(rows.find(r=>r.id === Number(id))),
  remove:id=>{
    const row = rows.find(r=>r.id === Number(id))
    dialog('¿Eliminar gasto?', '<p>'+esc(row.title)+' · '+money(row.cents)+'</p><p>'+(payments.linked(row.id) ? 'El vencimiento volverá a estar pendiente.' : 'Esta acción no se puede deshacer.')+'</p>',
      'Eliminar',()=>change('DELETE',row.id))
  },
  close:()=>modal.close(),
  day:date=>drill('date',date),
  category:name=>drill('category',name),
  search:()=>{
    search = !search
    filters.q = ''
    render()
    $('#search')?.focus()
  },
  clear:()=>setMonth(month),
  filters:filterForm,
  resetFilters:()=>{ modal.close(); actions.clear() },
  export:()=>{
    const data = matches()
    if (!data.length) return notice('No hay gastos para exportar')
    downloadCSV(csv(data),month+'-'+currency)
  }
}

document.querySelectorAll('[data-icon]').forEach(i=>i.innerHTML=icon(i.dataset.icon))
$('#demo').hidden = !demo
$('#theme').onclick = () => {
  dark = !dark
  localStorage.theme = dark ? 'dark' : 'light'
  theme()
}
$('#privacy').onclick = () => {
  hidden = !hidden
  if (hidden && filters.amount) {
    filters.amount = null
    notice('Se quitó el filtro de monto al ocultar los importes.')
  }
  localStorage.hideAmounts = hidden ? 'yes' : 'no'
  render()
}
document.addEventListener('click',e=>{
  const btn = e.target.closest('[data-act]')
  if (!btn || busy) return
  e.preventDefault()
  actions[btn.dataset.act](btn.dataset.value)
})
document.addEventListener('keydown',e=>{
  if (modal.open || editor.open || busy || e.repeat || e.ctrlKey || e.metaKey || e.altKey || $('main').hidden
    || e.target.matches('input,textarea,select,[contenteditable]')) return
  if (e.key.toLowerCase() === 'n') {
    e.preventDefault()
    actions.new()
  } else if (e.key === '/' && page() === 'resumen') {
    e.preventDefault()
    if (!search) actions.search()
    $('#search').focus()
  }
})
window.addEventListener('hashchange',()=>{ filters=emptyFilters(); search=false; render() })
modal.addEventListener('cancel',e=>{ if(busy) e.preventDefault() })
new ResizeObserver(()=>paint(canvas,dark)).observe(canvas)
theme()
try {
  if (demo) {
    rows = example()
    rows.unshift({id:Math.max(...rows.map(r=>r.id))+1,date:dateKey(),title:'Libro digital',category:'Educación',method:'Crédito',currency:'USD',cents:1299})
    budgets.set(month,55000000)
  } else {
    useCatalog(await api('GET','',undefined,'catalog'))
    const limits = await api('GET','',undefined,'budgets')
    budgets = new Map(limits.map(b=>[b.month,b.cents]))
  }
  await payments.load()
  $('main').hidden = false
  render()
} catch (error) {
  $('#error').hidden = false
  $('#error').textContent = 'No se pudieron cargar los gastos. Verificá el servidor local y recargá la página. ' + error.message
}
