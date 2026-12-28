import test from 'node:test'
import assert from 'node:assert/strict'
import { dateKey, categories, methods } from '../public/model.js'

// Exercise the same templates as the app without a browser dependency. Capture
// markup, including inline styles and accessible labels, before HTML parsing.
test('Hidden summaries do not reveal relative amounts, ranking or budget status', async t => {
  const month = dateKey().slice(0,7)
  const expense = (id,day,category) => ({
    id,date:month+'-'+day,category,title:'Compra '+id,method:'Débito',currency:'ARS',cents:100
  })
  const rows = [expense(3,'02','Hogar'),expense(2,'01','Comida'),expense(1,'01','Comida')]
  const responses = {
    '/api/catalog':{category:[...categories],method:[...methods]},
    '/api/budgets':[{month,cents:1000}],
    '/api/plans':{expenses:rows,links:[],plans:[]}
  }
  const elements = new Map()
  function select(selector) {
    if (selector==='.plot' || selector==='#search') return null
    if (!elements.has(selector)) elements.set(selector,{
      querySelectorAll:()=>[],addEventListener(){},setAttribute(){},classList:{toggle(){}}
    })
    return elements.get(selector)
  }
  let navigate
  const browser = {
    location:{hash:'',search:''},localStorage:{hideAmounts:'yes'},
    window:{addEventListener(type,callback){ if (type==='hashchange') navigate=callback }},
    document:{querySelector:select,querySelectorAll:()=>[],addEventListener(){},documentElement:{dataset:{}}},
    ResizeObserver:class { observe() {} },
    fetch:async path=>({ok:true,json:async()=>responses[path]})
  }
  for (const [key,value] of Object.entries(browser)) {
    const original = Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{configurable:true,value})
    t.after(()=>original ? Object.defineProperty(globalThis,key,original) : delete globalThis[key])
  }
  await import('../public/app.js')
  assert.equal(select('#error').textContent,undefined)
  function view(page) {
    browser.location.hash = '#'+page
    navigate()
    return select('#view').innerHTML
  }
  const capture = () => ['resumen','categorias','calendario'].map(view)
  const before = capture()
  assert.match(before[0],/data-act="category" data-value="Comida"/)
  assert.match(before[0],/2 gastos/)
  assert.doesNotMatch(before[0],/class="ring"|class="gauge"|% usado/)
  assert.doesNotMatch(before[1],/class="bar"/)
  assert.match(before[2],/aria-label="[^"]*2 gastos/)
  // Flip the largest category and day, going from below budget to over it.
  rows[0].cents = 9000
  const after = capture()
  for (const [i,html] of after.entries()) assert.equal(html,before[i])
  select('#privacy').onclick()
  const visible = capture()
  assert.match(visible[0],/Superaste el límite mensual/)
  assert.match(visible[0],/class="ring"/)
  assert.match(visible[1],/class="bar"/)
  assert.match(visible[2],/--heat:30%/)
  select('#privacy').onclick()
  assert.deepEqual(capture(),before)
})
