import { categories, methods, parseAmount, validate, sum, breakdown, dateKey, shiftMonth, csv, amountError, budgetStatus, timeline, recentExpenses, daysIn } from './model.js'
import { paint } from './landscape.js'
import { icon } from './icons.js'
import { example } from './demo.js'

const $ = selector => document.querySelector(selector)
const modal = $('#modal')
const canvas = $('canvas')
const demo = new URLSearchParams(location.search).has('demo')
const allMonths = 'Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre'.split(' ')
const currentMonth = () => dateKey().slice(0, 7)
const emptyFilters = () => ({ q: '', category: '', method: '', date: '' })
let rows = [], month = currentMonth(), filters = emptyFilters()
let budgets = new Map(), cumulative = false
let dark = localStorage.theme === 'dark'
let hidden = localStorage.hideAmounts === 'yes'
let search = false, busy = false, timer
const esc = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const normalize = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const fmt = new Intl.NumberFormat('es-AR',{minimumFractionDigits:2, maximumFractionDigits:2})
const money = cents => hidden ? '•••••' : '$ ' + fmt.format(cents/100)
const compact = cents => money(cents).replace(/,00$/, '')
const page = () => ['calendario','categorias'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'resumen'
const entries = () => rows.filter(r => r.date.startsWith(month))
const visible = r => (!filters.category || r.category === filters.category)
  && (!filters.method || r.method === filters.method) && (!filters.date || r.date === filters.date)
  && normalize(r.title).includes(normalize(filters.q.trim()))
const matches = () => entries().filter(visible)
const lastDay = () => daysIn(month)
const monthName = () => allMonths[Number(month.slice(5))-1] + ' ' + month.slice(0,4)
const plural = n => n === 1 ? '1 gasto' : n + ' gastos'
const buttons = (act, label, symbol) =>
  `<button class="plain" data-act="${act}" title="${label}" aria-label="${label}">${icon(symbol)}</button>`
const tile = i => `<span class="tile c${i}">${icon(i,21)}</span>`
const options = (items, selected) => items.map(s => `<option ${s === selected ? 'selected' : ''}>${s}</option>`).join('')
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
  month = value
  filters = emptyFilters()
  search = false
  render()
}
function render() {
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
  const [whole, fraction] = money(total).split(',')
  $('#total').innerHTML = `<strong>${whole}</strong>${fraction ? '<small>,'+fraction+'</small>' : ''}<b>ARS</b>`
  $('#total').classList.toggle('long',whole.length > 10)
  $('#facts').innerHTML = plural(data.length) + (data.length ? ' <span>·</span> ' + compact(Math.round(total/days)) + ' por día' : ' registrados')
  $('#status').innerHTML = demo ? 'Vista de ejemplo' : 'Datos locales &nbsp; · &nbsp; <a href="/?demo">Ver ejemplo</a>'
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
  const active = ['category','method','date'].some(k => filters[k])
  return `<div class="overview">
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
        ${active ? `<button class="chip" data-act="clear">${[filters.category,filters.method,filters.date && dayName(filters.date)].filter(Boolean).join(' · ')} ${icon('close',15)}</button>` : ''}
        <div id="results">${results()}</div>
      </section>
    </div>
    ${budgetPanel(sum(data))}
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
        <span class="concept"><strong>${esc(r.title)}</strong><small>${r.category} &nbsp;·&nbsp; ${r.method}</small></span>
        <b>${money(r.cents)}</b>${icon('more',18)}
      </button>`).join('')}
    </section>`).join('')
}

function distribution(data) {
  const parts = breakdown(data), total = sum(data)
  let ticks = '', index = 0, limit = parts[0]?.total || 0
  for (let i = 0; i < 100; i++) {
    while ((i+.5)*total/100 > limit && index < parts.length-1) limit += parts[++index].total
    ticks += `<path class="c${parts[index]?.index ?? 'x'}" d="M100 6v21" transform="rotate(${i*3.6} 100 100)"/>`
  }
  return `<div class="ring">
    <svg viewBox="0 0 200 200" aria-hidden="true">${ticks}</svg>
    <div><strong>${parts.length}</strong>${parts.length === 1 ? 'Categoría' : 'Categorías'}</div>
  </div>` + (parts.length ? parts.map(p =>
    `<button class="legend c${p.index}" data-act="category" data-value="${p.name}">
       <i></i>${p.name}<b>${compact(p.total)}</b><small>${Math.round(100*p.total/total)}%</small>
     </button>`).join('') : '<p class="muted">Acá vas a ver cómo se reparten tus gastos.</p>')
}

function categoryPage(data) {
  const parts = breakdown(data), total = sum(data)
  return `<div class="heading"><h2>Categorías</h2><span>${plural(data.length)}</span></div>
    ${[...parts, ...categories.map((name,index) => ({name,index,total:0,count:0})).filter(c=>!parts.some(p=>p.name===c.name))]
      .map(p => `<button class="category c${p.index}" data-act="${p.count ? 'category' : 'new'}" data-value="${p.name}">
      ${tile(p.index)}<span class="concept"><strong>${p.name}</strong><small>${plural(p.count)}</small></span>
      <span class="bar"><i style="width:${total ? p.total*100/total : 0}%"></i></span>
      <b>${money(p.total)}</b>${icon(p.count ? 'next' : 'plus',18)}</button>`).join('')}`
}

function calendar(data) {
  const start = (new Date(month+'-01T12:00:00').getDay()+6)%7
  const map = Object.groupBy(data,r=>r.date)
  const max = Math.max(1,...Object.values(map).map(sum))
  let html = '<div class="heading"><h2>Calendario</h2><span>Elegí un día para ver o cargar gastos</span></div><div class="calendar">'
  html += ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=>'<span>'+d+'</span>').join('')
  html += '<i></i>'.repeat(start)
  for (let i=1;i<=lastDay();i++) {
    const date = month+'-'+String(i).padStart(2,'0')
    const total = sum(map[date] || [])
    html += `<button data-act="${total ? 'day' : 'new'}" data-value="${date}" class="${date===dateKey() ? 'today' : ''}"
      aria-label="${dayName(date)} · ${total ? money(total) : 'Nuevo gasto'}" style="--heat:${total ? 6+total*24/max : 0}%">
      ${i}${total ? '<small>'+compact(total)+'</small>' : ''}</button>`
  }
  return html+'</div>'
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
  const targetMonth = row ? row.date.slice(0,7) : month
  if (targetMonth !== month || (row && !visible(row))) setMonth(targetMonth)
  else render()
  notice(method === 'DELETE' ? 'Gasto eliminado' : id ? 'Gasto actualizado' : 'Gasto registrado')
}

function expenseForm(row, preset='', copy=null) {
  const initial = row || copy
  const recent = recentExpenses(rows)
  const shortcuts = !initial && recent.length ? `
    <div class="recents">
      <span>Repetir reciente</span>
      <div>${recent.map(item=>`<button type="button" data-act="repeat" data-value="${item.id}"
        class="c${categories.indexOf(item.category)}" title="${esc(item.title)}">${icon(categories.indexOf(item.category),15)}<span>${esc(item.title)}</span></button>`).join('')}</div>
    </div>` : ''
  const date = preset.includes('-') ? preset : filters.date || (month === currentMonth() ? dateKey() : month+'-01')
  const cat = categories.includes(preset) ? preset : filters.category
  dialog(row ? 'Editar gasto' : copy ? 'Repetir gasto' : 'Nuevo gasto', `
    ${shortcuts}
    <label>Monto en pesos argentinos
      <div class="amount"><span>$</span><input name="amount" aria-label="Monto" autofocus required inputmode="decimal" maxlength="18" autocomplete="off"
        value="${initial ? fmt.format(initial.cents/100) : ''}" placeholder="0,00"></div>
    </label>
    <label>Concepto<input name="title" required maxlength="80" placeholder="Ej. Almuerzo" value="${esc(initial?.title || '')}"></label>
    <div class="pair">
      <label>Categoría<select name="category">${options(categories,initial?.category || cat)}</select></label>
      <label>Medio de pago<select name="method">${options(methods,initial?.method || filters.method)}</select></label>
    </div>
    <label>Fecha<input type="date" name="date" required min="1900-01-01" max="2099-12-31" value="${row?.date || date}"></label>
    ${row ? `<div class="rowTools">
      <button class="text" type="button" data-act="copy" data-value="${row.id}">${icon('copy',16)} Repetir gasto</button>
      <button class="danger" type="button" data-act="remove" data-value="${row.id}">${icon('trash',16)} Eliminar gasto</button>
    </div>` : '<label class="again"><input type="checkbox" name="again"> Guardar y cargar otro</label><span role="status" id="saved"></span>'}
    `, row ? 'Guardar cambios' : 'Guardar gasto', async form => {
    const item = {title:form.title.trim(),cents:parseAmount(form.amount),method:form.method,category:form.category,date:form.date}
    const error = validate(item)
    if (error) throw new Error(error)
    await change(row ? 'PUT' : 'POST',row?.id,item)
    if (form.again) {
      expenseForm(null,item.date)
      modal.querySelector('[name="again"]').checked = true
      $('#saved').textContent = 'Gasto guardado. Podés cargar el siguiente.'
      return true
    }
  })
  if (copy) modal.querySelector('[name="amount"]').select()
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

const actions = {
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
    dialog('¿Eliminar gasto?', '<p>'+esc(row.title)+' · '+money(row.cents)+'</p><p>Esta acción no se puede deshacer.</p>',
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
  filters:()=>dialog('Filtrar movimientos',`
    <label>Categoría<select name="category"><option value="">Todas</option>${options(categories,filters.category)}</select></label>
    <label>Medio de pago<select name="method"><option value="">Todos</option>${options(methods,filters.method)}</select></label>
    <label>Día del mes<input type="date" name="date" min="${month}-01" max="${month}-${lastDay()}" value="${filters.date}"></label>
    <button class="text" type="button" data-act="resetFilters">Limpiar filtros</button>`, 'Aplicar', form=>{
    Object.assign(filters,form)
    render()
  }),
  resetFilters:()=>{ modal.close(); actions.clear() },
  export:()=>{
    const data = matches()
    if (!data.length) return notice('No hay gastos para exportar')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([csv(data)],{type:'text/csv;charset=utf-8'}))
    link.download = 'Kliknance-'+month+(demo ? '-ejemplo' : '')+'.csv'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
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
  if (modal.open || busy || e.repeat || e.ctrlKey || e.metaKey || e.altKey || $('main').hidden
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
    budgets.set(month,55000000)
  } else {
    const [expenses, limits] = await Promise.all([api(),api('GET','',undefined,'budgets')])
    rows = expenses
    budgets = new Map(limits.map(b=>[b.month,b.cents]))
  }
  $('main').hidden = false
  render()
} catch (error) {
  $('#error').hidden = false
  $('#error').textContent = 'No se pudieron cargar los gastos. Verificá el servidor local y recargá la página. ' + error.message
}
