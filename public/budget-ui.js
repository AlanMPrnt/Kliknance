import { categories, parseAmount, shiftMonth, validate } from './model.js'
import { byCategory, projection, previewRoom, validateCaps } from './limits.js'
import { icon } from './icons.js'

export function budgetTools(ctx) {
  const { api, demo, dialog, notice, render, compact, fmt, tile, monthName, buttons, esc, payments } = ctx
  const caps = new Map()
  const getCaps = key => caps.get(key) || {}
  const form = () => document.querySelector('#modal form')
  function populate(rows) {
    caps.clear()
    for (const {month,category,cents} of rows) {
      if (!caps.has(month)) caps.set(month,{})
      caps.get(month)[category] = cents
    }
  }
  async function load() {
    if (demo) {
      caps.set(ctx.month,{Comida:14500000,Transporte:7000000,Hogar:8000000,
        Compras:11000000,Ocio:3500000,Servicios:6000000,Salud:4000000})
    } else populate(await api('GET','',undefined,'limits'))
  }

  function meter({spent,reserved,used,limit}) {
    if (ctx.hidden || !limit) return ''
    const scale = Math.max(limit,used)
    return `<span class="meter" aria-hidden="true">
      <i style="width:${100*spent/scale}%"></i><i class="stripes" style="width:${100*reserved/scale}%"></i>
      ${limit<used ? '<em style="left:'+100*limit/scale+'%"></em>' : ''}
    </span>`
  }

  function budgetPanel(data) {
    const limit = ctx.budgets.get(ctx.month)
    const {pending} = payments.ledger(ctx.month)
    const alerts = byCategory(data,pending,getCaps(ctx.month)).filter(p=>p.balance<0)
    const warning = alerts.length && !ctx.hidden && ctx.page()!=='categorias' ?
      '<a class="capAlert" href="#categorias">'+(alerts.length===1?alerts[0].name+' supera su límite':alerts.length+' categorías superan su límite')+icon('next',15)+'</a>' : ''
    if (!limit) return `<section class="budget">
      <h2>Presupuesto</h2>
      <p>Elegí un límite para ver cuánto te queda después de los pagos pendientes del mes.</p>
      <button class="text" data-act="budget">${icon('target',18)} Definir límite mensual</button>
      ${warning}
    </section>`
    const status = projection(data,pending,limit,ctx.month)
    const {balance,days,perDay,spent,reserved} = status
    const header = `<div class="heading"><h2>Presupuesto</h2>${buttons('budget','Editar presupuesto','edit')}</div>`
    if (ctx.hidden) return '<section class="budget">'+header+'<p>Importes ocultos</p></section>'
    const message = balance<0 ? (spent>limit ? 'Ya superaste el límite del mes.' : 'Los pagos pendientes superan tu saldo.')
      : !balance ? 'Sin margen para más gastos.' : !days ? 'Mes cerrado' :
      compact(perDay)+' por día · '+days+(days===1?' día restante':' días restantes')
    return `<section class="budget ${balance<0?'over':''}">
      ${header}
      <div class="balance"><strong>${compact(Math.abs(balance))}</strong> ${balance<0?'de exceso':days?'disponibles':'sin asignar'}</div>
      ${meter(status)}
      <div class="budgetLine">Límite mensual<b>${compact(limit)}</b></div>
      <div class="budgetLine"><span><i></i>Gastado · ${Math.round(spent*100/limit)}%</span><b>${compact(spent)}</b></div>
      ${reserved ? '<a class="budgetLine" href="#pagos"><span><i class="stripes"></i>Pendiente del mes</span><b>'+compact(reserved)+'</b></a>' : ''}
      <p>${message}</p>
      ${warning}
    </section>`
  }

  function categoryRow(part) {
    const {name,index,expenses,dues,spent,reserved,limit,balance} = part
    const n = expenses.length
    const note = !limit ? 'Sin límite' : balance<0 ? compact(-balance)+' de exceso' :
      balance===0 ? 'Límite alcanzado' : 'Quedan '+compact(balance)
    const info = n===1 ? '1 gasto' : n+' gastos'
    const line = (date,title,cents,act,value) => `<button data-act="${act}" data-value="${value}">
      <small>${date.slice(8)}/${date.slice(5,7)}</small><span>${esc(title)}</span><b>${compact(cents)}</b>${icon('next',14)}</button>`
    return `<details class="capRow c${index}">
      <summary>
        ${tile(index)}
        <span class="capBody">
          <span class="capTop"><strong>${name}</strong><b>${compact(spent)}${limit?'<small> / '+compact(limit)+'</small>':''}</b></span>
          ${meter(part)}
          <span class="capBottom"><span>${reserved ? compact(reserved)+' pendiente' : info}</span>
            <span class="${balance<0?'urgent':''}">${note}</span></span>
        </span>
        ${icon('next',16)}
      </summary>
      <div class="capDetail">
        ${dues.length?'<h3>Pendientes del mes</h3>'+dues.map(p=>line(p.due,p.plan.title,p.cents,'pay',p.plan.id)).join(''):''}
        ${n?'<h3>Últimos gastos</h3>'+expenses.slice(0,3).map(r=>line(r.date,r.title,r.cents,'edit',r.id)).join(''):''}
        <div>
          <button class="text" data-act="new" data-value="${name}">${icon('plus',15)} Nuevo gasto</button>
          ${n?'<button class="text" data-act="category" data-value="'+name+'">Ver gastos ('+n+') '+icon('arrow',15)+'</button>':''}
          <button class="text" data-act="caps" data-value="${index}">${icon('target',15)} ${limit?'Editar':'Definir'} límite</button>
        </div>
      </div>
    </details>`
  }

  function categoryPage(data) {
    if (ctx.hidden) return '<h2>Categorías</h2><div class="empty"><button class="text" data-act="reveal">'+icon('eye')+' Mostrar importes para ver límites</button></div>'
    const parts = byCategory(data,payments.ledger(ctx.month).pending,getCaps(ctx.month))
    const count = parts.filter(p=>p.limit).length
    const over = parts.filter(p=>p.balance<0).length
    return `<div class="capGrid">
      <section>
        <div class="heading"><h2>Categorías</h2>
          <button class="secondary" data-act="caps">${icon('target',17)} ${count?'Editar':'Definir'} límites</button>
        </div>
        <div class="capKey"><span><i></i>Gastado</span><span><i class="stripes"></i>Pendiente</span>
          <span>${over?over+' sobre el límite':count?count+' con límite':'Sin límites'}</span></div>
        ${parts.map(categoryRow).join('')}
      </section>
      <div class="sideBudget">
        ${budgetPanel(data)}
        <p class="formNote capNote">Los límites por categoría son independientes del presupuesto mensual. Ambos incluyen los pagos pendientes del mes.</p>
      </div>
    </div>`
  }

  function capForm(index) {
    const key = ctx.month
    const previous = shiftMonth(key,-1)
    const before = getCaps(previous)
    const current = getCaps(key)
    const limit = ctx.budgets.get(key)
    const names = categories.map((name,i)=>`<label class="capField c${i}">
      <span>${icon(i,16)} ${name}</span>
      <input inputmode="decimal" name="cap${i}" maxlength="18" autocomplete="off" placeholder="Sin límite"
        ${Number(index)===i?'autofocus':''} value="${current[name]?fmt.format(current[name]/100):''}">
    </label>`)
    dialog('Límites por categoría',`
      <p class="formNote">${monthName(key)} · En pesos. Dejá en blanco las categorías sin límite.</p>
      <div class="capFields">${names.join('')}</div>
      <div class="capSum" role="status"></div>
      ${Object.keys(before).length?'<button class="text useLast" type="button">'+icon('copy',15)+' Copiar límites de '+monthName(previous).toLowerCase()+'</button>':''}
    `,'Guardar límites',async fields=>{
      const values = read(fields)
      const error = validateCaps(values)
      if (error) throw new Error(error)
      if (demo) caps.set(key,values)
      else populate(await api('PUT',key,values,'limits'))
      render()
      notice('Límites de '+monthName(key).toLowerCase()+' guardados')
    })
    const editor = form()
    function read(fields) {
      const values = {}
      categories.forEach((name,i)=>{
        const input = fields['cap'+i].trim()
        if (input) values[name] = parseAmount(input)
      })
      return values
    }
    function refresh() {
      const values = read(Object.fromEntries(new FormData(editor)))
      const error = validateCaps(values)
      const total = Object.values(values).reduce((a,b)=>a+b,0)
      const info = editor.querySelector('.capSum')
      info.classList.toggle('urgent',!!error || (!!limit && total>limit))
      info.textContent = error || 'Suma de límites · '+compact(total)+(limit?' de '+compact(limit)+' mensuales':'')
    }
    const copy = editor.querySelector('.useLast')
    if (copy) copy.onclick = ()=>{
      categories.forEach((name,i)=>{ editor.elements['cap'+i].value = before[name]?fmt.format(before[name]/100):'' })
      refresh()
    }
    editor.oninput = refresh
    refresh()
    if (index!=null) editor.elements['cap'+index].select()
  }

  function previewExpense(id,payment) {
    const editor = form()
    const feedback = editor.querySelector('.impact')
    if (ctx.hidden) return
    function update() {
      feedback.replaceChildren()
      const {date,category,amount,method} = editor.elements
      const item = {date:date.value,category:payment?.plan.category ?? category.value,cents:parseAmount(amount.value),method:method.value,title:'Vista previa'}
      if (validate(item)) return
      const key = item.date.slice(0,7)
      const values = getCaps(key)
      const limit = ctx.budgets.get(key)
      if (!limit && !values[item.category]) return
      const {pending} = payments.ledger(key)
      const result = previewRoom(ctx.rows,pending,limit,values,item,id,payment)
      const line = (label,value) => value===null?'':`<span class="${value<0?'urgent':''}">
        ${label}<b>${value<0?'Exceso de ': 'Quedan '}${compact(Math.abs(value))}</b></span>`
      feedback.innerHTML = line(item.category,result.category)+line(monthName(key),result.month)+
        (payment ? '<small>'+(payment.due.startsWith(key)?'Reemplaza el importe pendiente.':'Se descuenta del presupuesto del mes de pago.')+'</small>' :
          pending.length?'<small>Incluye los pagos pendientes del mes.</small>':'')
    }
    editor.oninput = update
    update()
  }

  return {load,categoryPage,budgetPanel,capForm,previewExpense}
}
