import { dateKey, shiftMonth, daysIn, categories, methods, parseAmount, validate, sum } from './model.js'
import { monthlyPayments, occurrence, kinds, validatePlan, matchesPayment } from './schedules.js'
import { icon } from './icons.js'

const shortDate = s => s.split('-').reverse().join('/')
const frequency = p => p.count ? p.count+' cuotas' : p.interval === 12 ? 'Anual' : 'Mensual'
const detail = item => item.plan.count ? 'Cuota '+item.n+' de '+item.plan.count : kinds[item.plan.kind]
const order = (a,b) => b.date.localeCompare(a.date) || b.id-a.id
const nextId = rows => 1 + rows.reduce((max,r)=>Math.max(max,r.id),0)
const choice = (value,label,current) =>
  `<option value="${value}" ${current === value ? 'selected' : ''}>${label}</option>`

export function paymentTools(ctx) {
  const { api, demo, dialog, notice, render, esc, compact, fmt, options, tile, monthName, setMonth } = ctx
  const modal = document.querySelector('#modal')
  let plans = [], links = [], managing = false
  const find = id => plans.find(p=>p.id === Number(id))
  const hasPayments = id => links.some(l=>l.planId === id)
  const ledger = key => monthlyPayments({plans,links,expenses:ctx.rows},key)
  const record = data => {
    plans = data.plans
    links = data.links
    ctx.rows = data.expenses
  }

  async function load() {
    if (!demo) return record(await api('GET','',undefined,'plans'))
    const key = ctx.month
    const today = new Date().getDate()
    const day = n => key+'-'+String(Math.max(1,Math.min(n,daysIn(key)))).padStart(2,'0')
    plans = [
      {id:1,title:'Cuota del gimnasio',kind:'recurring',date:day(today-3),cents:2950000,
        category:'Salud',method:'Transferencia',interval:1,count:0},
      {id:2,title:'Música en streaming',kind:'subscription',date:day(today+1),cents:675000,
        category:'Ocio',method:'Débito',interval:1,count:0},
      {id:3,title:'Monitor',kind:'installments',date:day(today+5),cents:20000000,
        category:'Compras',method:'Crédito',interval:1,count:3},
      {id:4,title:'Dominio web',kind:'subscription',date:shiftMonth(key,2)+'-08',cents:2420000,
        category:'Servicios',method:'Crédito',interval:12,count:0}
    ]
  }

  function markDeleted(id) {
    links = links.filter(l=>l.expenseId!==id)
  }

  async function savePlan(plan,id) {
    if (!demo) record(await api(id?'PUT':'POST',id,plan,'plans'))
    else {
      const saved = {...plan,id:id || nextId(plans)}
      plans = [saved,...plans.filter(p=>p.id!==id)]
    }
    managing = false
    const key = plan.date.slice(0,7)
    if (!id || !occurrence(plan,ctx.month)) setMonth(key)
    else render()
    if (location.hash !== '#pagos') location.hash = 'pagos'
    notice(id ? 'Plan actualizado' : 'Pago programado')
  }

  function removePlan(id) {
    const plan = find(id)
    dialog('¿Eliminar el plan?',`<p>Se quitarán todos los vencimientos pendientes de <b>${esc(plan.title)}</b>. Los gastos que ya registraste se conservan en Movimientos.</p>`,
      'Eliminar plan',async()=>{
        if (!demo) record(await api('DELETE',plan.id,undefined,'plans'))
        else {
          plans = plans.filter(p=>p.id!==plan.id)
          links = links.filter(l=>l.planId!==plan.id)
        }
        managing = plans.length > 0
        render()
        notice('Plan eliminado')
      })
  }

  function planForm(id) {
    const original = find(id)
    const locked = !!original && hasPayments(original.id)
    const first = ctx.month === dateKey().slice(0,7) ? dateKey() : ctx.month+'-01'
    const current = original || {kind:'recurring',title:'',date:first,category:categories[5],method:methods[0],interval:1}
    dialog(original ? 'Editar plan' : 'Programar pago',`
      <div class="pair">
        <label>Tipo<select name="kind" ${locked?'disabled':''}>
          ${Object.entries(kinds).map(([key,name])=>choice(key,name,current.kind)).join('')}
        </select></label>
        <label id="frequency">Frecuencia<select name="interval" ${locked?'disabled':''}>
          ${choice(1,'Mensual',current.interval)}${choice(12,'Anual',current.interval)}
        </select></label>
        <label id="pieces">Cuotas mensuales<input name="count" type="number" min="2" max="120" value="${current.count || 3}" ${locked?'readonly':''}></label>
      </div>
      <label>Concepto<input name="title" maxlength="80" required autofocus value="${esc(current.title)}" placeholder="Ej. Internet"></label>
      <label><span id="amountLabel">Monto por pago</span> (ARS)
        <div class="amount"><span>$</span><input name="amount" aria-label="Monto" autocomplete="off" required
          inputmode="decimal" maxlength="18" placeholder="0,00" value="${original?fmt.format(current.cents/100):''}"
          ${locked && current.count?'readonly':''}></div>
      </label>
      <div class="pair">
        <label>Categoría<select name="category">${options(categories,current.category)}</select></label>
        <label>Medio de pago<select name="method">${options(methods,current.method)}</select></label>
      </div>
      <label>Primer vencimiento<input type="date" name="date" min="1900-01-01" max="2099-12-31" required
        value="${current.date}" ${locked?'readonly':''}></label>
      <p class="planHint" role="status"></p>
      ${locked ? '<p class="planHint">Ya hay pagos registrados. Sus datos se conservan y el calendario queda fijo.</p>' : ''}
      ${original ? '<button type="button" class="danger" data-act="removePlan" data-value="'+original.id+'">'+icon('trash',16)+' Eliminar plan</button>' : ''}
    `,original?'Guardar cambios':'Programar',async()=>{
      const item = read()
      const error = validatePlan(item)
      if (error) throw new Error(error)
      await savePlan(item,original?.id)
    })
    const form = modal.querySelector('form')
    const fields = form.elements
    function read() {
      const installments = fields.kind.value==='installments'
      return {kind:fields.kind.value,title:fields.title.value.trim(),date:fields.date.value,
        cents:parseAmount(fields.amount.value),category:fields.category.value,method:fields.method.value,
        interval:installments ? 1 : Number(fields.interval.value),count:installments ? Number(fields.count.value) : 0}
    }
    function preview() {
      const item = read()
      const split = item.kind === 'installments'
      fields.count.disabled = !split
      fields.count.required = split
      form.querySelector('#pieces').hidden = !split
      form.querySelector('#frequency').hidden = split
      form.querySelector('#amountLabel').textContent = split ? 'Precio total con intereses incluidos' : 'Monto por pago'
      let hint = 'Cada vencimiento queda pendiente hasta que registres el pago.'
      if (split && !validatePlan({...item,title:'Preview'})) {
        const start = item.date.slice(0,7)
        const last = occurrence(item,shiftMonth(start,item.count-1))
        const remainder = item.cents % item.count
        const regular = compact(last.cents)
        hint = (remainder ? remainder+' de '+compact(last.cents+1)+' y '+(item.count-remainder)+' de '+regular :
          item.count+' cuotas de '+regular) + '. Último vencimiento el '+shortDate(last.due)+'.'
      }
      form.querySelector('.planHint').textContent = hint
    }
    const chosen = new Set()
    for (const field of [fields.category,fields.method]) field.onchange = () => chosen.add(field.name)
    fields.kind.onchange = () => {
      if (!original) {
        const split = fields.kind.value === 'installments'
        if (!chosen.has('category')) fields.category.value = split ? categories[3] : current.category
        if (!chosen.has('method')) fields.method.value = split ? methods[1] : current.method
      }
      preview()
    }
    form.oninput = preview
    preview()
  }

  function candidates(item) {
    const used = new Set(links.map(l=>l.expenseId))
    const today = dateKey()
    return ctx.rows.filter(row=>!used.has(row.id) && matchesPayment(item,row,today))
  }

  function linkForm(id) {
    const key = ctx.month
    const item = ledger(key).pending.find(p=>p.plan.id===Number(id))
    if (!item) return notice('Este vencimiento ya no está pendiente')
    const {plan,due,cents} = item
    const choices = candidates(item)
    dialog('Vincular gasto',`
      <p class="payTitle">${esc(plan.title)} · ${compact(cents)}</p>
      <p class="planHint">${detail(item)} · Vence el ${shortDate(due)}. Elegí un gasto de ${plan.category} del mismo monto, hasta 31 días antes o después del vencimiento.</p>
      ${choices.map((row,i)=>`<label class="linkChoice">
        <input type="radio" name="expenseId" value="${row.id}" required ${i===0?'autofocus':''}>
        <span>${esc(row.title)}<small>${shortDate(row.date)} · ${row.method}</small></span>
      </label>`).join('')}
      <p class="planHint">El pago quedará registrado con la fecha y el medio del gasto original. No se sumará otro gasto.</p>
      <button type="button" class="text" data-act="pay" data-value="${plan.id}">Volver a registrar pago</button>
    `,'Vincular',async form=>{
      const existing = choices.find(row=>row.id===Number(form.expenseId))
      if (!existing) throw new Error('Elegí un gasto para vincular.')
      if (demo) links.push({planId:plan.id,month:key,expenseId:existing.id})
      else record(await api('POST',plan.id+'/pay',{month:key,existing,originalPlan:plan},'plans'))
      render()
      notice('Gasto vinculado al pago')
    })
  }

  function payForm(id) {
    const key = ctx.month
    const item = ledger(key).pending.find(p=>p.plan.id===Number(id))
    if (!item) return notice('Este vencimiento ya no está pendiente')
    const {plan,due,cents} = item
    const today = dateKey()
    dialog('Registrar pago',`
      <p class="payTitle">${esc(plan.title)}</p>
      <p class="planHint">${detail(item)} · Vence el ${shortDate(due)}</p>
      ${candidates(item).length ? `<button type="button" class="text" data-act="linkExpense" data-value="${plan.id}">¿Ya lo cargaste? Vincular gasto existente</button>` : ''}
      <label>Monto pagado (ARS)<div class="amount"><span>$</span>
        <input name="amount" aria-label="Monto pagado" inputmode="decimal" required maxlength="18" value="${fmt.format(cents/100)}" ${plan.count?'readonly':''}>
      </div></label>
      <label>Fecha de pago<input type="date" name="date" value="${today}" min="1900-01-01" max="${today}" required></label>
      <label>Medio de pago<select name="method">${options(methods,plan.method)}</select></label>
      <p class="planHint">Se sumará a tus gastos en la fecha de pago. Kliknance solo registra el movimiento.</p>
    `,'Registrar pago',async form=>{
      const expense = {title:plan.title,category:plan.category,cents:parseAmount(form.amount),date:form.date,method:form.method}
      const error = validate(expense)
      if (error) throw new Error(error)
      if (!demo) record(await api('POST',plan.id+'/pay',{...expense,month:key},'plans'))
      else {
        const expenseId = nextId(ctx.rows)
        ctx.rows = [...ctx.rows,{...expense,id:expenseId}].sort(order)
        links.push({planId:plan.id,month:key,expenseId})
      }
      render()
      notice('Pago registrado el '+shortDate(expense.date))
    })
  }

  function firstUnpaid(plan) {
    const paid = new Set(links.filter(l=>l.planId === plan.id).map(l=>l.month))
    let key = plan.date.slice(0,7)
    while (paid.has(key)) key = shiftMonth(key,plan.interval)
    return occurrence(plan,key)
  }

  function overview() {
    const {pending,outstanding} = ledger(ctx.month)
    const message = pending.length ? compact(outstanding)+' pendientes' : plans.length ? 'Sin pagos pendientes' : 'Programar pagos y cuotas'
    return `<a class="payLink" href="#pagos">${icon('calendar',17)}<span>${message}</span>${icon('next',15)}</a>`
  }

  function paymentRow(item) {
    const {plan,due,expense,cents} = item
    const today = dateKey()
    const label = expense ? 'Pagado el '+shortDate(expense.date) : due<today ? 'Vencido' : due===today ? 'Vence hoy' : detail(item)
    const late = !expense && due<=today
    return `<div class="paymentRow">
      <button class="dueInfo" data-act="plan" data-value="${plan.id}" title="Editar plan">
        <span class="dateTile ${late?'urgent':''}"><b>${due.slice(-2)}</b>${monthName(due.slice(0,7)).slice(0,3)}</span>
        <span class="concept"><strong>${esc(plan.title)}</strong>
          <small class="${late?'urgent':''}">${label}${late || expense?' · '+detail(item):' · '+esc(plan.method)}</small>
        </span>
      </button>
      <b>${compact(expense?.cents ?? cents)}</b>
      <button class="record ${expense?'settled':''}" data-act="${expense?'edit':'pay'}" data-value="${expense?.id ?? plan.id}"
        aria-label="${expense?'Ver gasto':'Registrar pago'} de ${esc(plan.title)}">${expense?'Ver gasto':'Registrar'}</button>
    </div>`
  }

  function planRow(plan) {
    const next = firstUnpaid(plan)
    const past = next && next.due < dateKey()
    return `<div class="paymentRow">
      <button class="dueInfo" data-act="plan" data-value="${plan.id}">
        ${tile(categories.indexOf(plan.category))}
        <span class="concept"><strong>${esc(plan.title)}</strong><small>${kinds[plan.kind]} · ${frequency(plan)}</small></span>
      </button>
      <b>${compact(plan.cents)}${plan.count?'<small> total</small>':''}</b>
      ${next ? `<button class="record ${past?'urgent':''}" data-act="dueMonth" data-value="${next.due.slice(0,7)}" title="Ir al primer vencimiento pendiente">${shortDate(next.due)} ${icon('next',14)}</button>` : '<span class="settled">Completo</span>'}
    </div>`
  }

  function forecast() {
    const periods = Array.from({length:6},(_,i)=>shiftMonth(ctx.month,i)).filter(k=>k<='2099-12')
    const amounts = periods.map(key=>ledger(key).outstanding)
    const max = Math.max(...amounts,1)
    return `<aside class="forecast"><h2>Por pagar</h2>
      <p>Pendientes por mes, sin incluir los pagos registrados.</p>
      ${periods.map((key,i)=>`<button data-act="dueMonth" data-value="${key}" ${i===0?'aria-current="date"':''}>
        <span>${monthName(key).slice(0,3)} ${key.slice(2,4)}</span>
        <span class="track"><i style="width:${ctx.hidden?0:amounts[i]*100/max}%"></i></span>
        <b>${compact(amounts[i])}</b>
      </button>`).join('')}
      <div class="dueTotal">Total de ${periods.length} ${periods.length===1?'mes':'meses'}<strong>${compact(amounts.reduce((a,b)=>a+b,0))}</strong></div>
    </aside>`
  }

  function view() {
    const {pending,paidItems,outstanding,paid} = ledger(ctx.month)
    const oldest = plans.map(firstUnpaid).filter(Boolean).map(p=>p.due.slice(0,7)).sort()[0]
    const prompt = oldest && oldest < ctx.month && !managing ?
      `<button class="priorMonth" data-act="dueMonth" data-value="${oldest}">${icon('calendar',17)} Hay pagos pendientes en ${monthName(oldest).toLowerCase()} ${icon('arrow',15)}</button>` : ''
    const head = `<div class="heading paymentHead"><h2>Pagos</h2>
      <button class="primary" data-act="plan">${icon('plus',18)} Programar pago</button></div>
      <button class="text manageMethods" data-act="methods">Medios de pago ${icon('arrow',16)}</button>`
    if (!plans.length) return head+`<section class="empty planEmpty">${icon('calendar',34)}
      <h3>Organizá tus próximos vencimientos</h3>
      <p>Agregá un gasto fijo, una suscripción o una compra en cuotas. Cada pago se suma al resumen cuando lo registrás.</p>
      ${demo?'':'<a href="/?demo#pagos">Probar con datos de ejemplo</a>'}</section>`
    return head+`<div class="payGrid">
      <div class="ledger">
        <div class="switch" role="group" aria-label="Vista de pagos">
          <button data-act="dues" aria-pressed="${!managing}">Vencimientos</button>
          <button data-act="manage" aria-pressed="${managing}">Mis planes · ${plans.length}</button>
        </div>
        ${managing ? '<p class="planHint">Elegí un plan para editarlo o su fecha para ver el primer pago pendiente.</p>'+plans.map(planRow).join('') :
          prompt+`<h3 class="dueHead">Pendientes · ${pending.length}<b>${compact(outstanding)}</b></h3>
          ${pending.map(paymentRow).join('') || '<p class="planHint">No quedan vencimientos pendientes este mes.</p>'}
          ${paidItems.length ? '<h3 class="dueHead">Pagados · '+paidItems.length+'<b>'+compact(paid)+'</b></h3>'+paidItems.map(paymentRow).join('') : ''}`}
      </div>
      ${forecast()}
    </div>`
  }

  function dayView(date) {
    const pending = ledger(ctx.month).pending.filter(p=>p.due === date)
    const expenses = ctx.rows.filter(r=>r.date===date && (r.currency ?? 'ARS')==='ARS')
    dialog(shortDate(date),`
      <h3 class="dueHead">Pendientes<b>${compact(sum(pending))}</b></h3>
      ${pending.map(paymentRow).join('')}
      ${expenses.length ? '<h3 class="dueHead">Gastos del día<b>'+compact(sum(expenses))+'</b></h3>' : ''}
      ${expenses.map(r=>`<button type="button" class="entry" data-act="edit" data-value="${r.id}">${tile(categories.indexOf(r.category))}<span class="concept"><strong>${esc(r.title)}</strong></span><b>${compact(r.cents)}</b></button>`).join('')}
      <button type="button" class="text addToday" data-act="new" data-value="${date}">${icon('plus',17)} Nuevo gasto</button>`)
  }

  return {
    rename(kind,previous,name) {
      for (const plan of plans) if (plan[kind] === previous) plan[kind] = name
    },
    fixed:id=>!!find(links.find(l=>l.expenseId===id)?.planId)?.count,
    load, markDeleted, ledger, view, overview, linked:id=>links.some(l=>l.expenseId===id),
    actions: {
      plan:planForm, pay:payForm, linkExpense:linkForm, removePlan, dayView,
      manage:()=>{ managing = true; render() },
      dues:()=>{ managing = false; render() },
      dueMonth:key=>{ managing = false; setMonth(key) }
    }
  }
}
