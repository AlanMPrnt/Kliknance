import test from 'node:test'
import assert from 'node:assert/strict'

// February puts two months of the four-month demo on each side of New Year.
async function openDemo(t) {
  t.mock.timers.enable({apis:['Date'],now:new Date(2026,1,12,12).getTime()})
  const nodes = new Map()
  function get(key) {
    if (!nodes.has(key)) nodes.set(key,{
      dataset:{},classList:{toggle(){}},querySelector:get,querySelectorAll:()=>[],
      setAttribute(){},addEventListener(name,fn){this[name]=fn},
      showModal(){this.open=true},close(){this.open=false},focus(){document.activeElement=this}
    })
    return nodes.get(key)
  }
  const globals = {
    window:get('window'),document:Object.assign(get('document'),{documentElement:get('html')}),
    location:{hash:'#resumen',search:'?demo'},localStorage:{},ResizeObserver:class {observe(){}}
  }
  for (const [key,value] of Object.entries(globals)) {
    globalThis[key] = value
    t.after(()=>{delete globalThis[key]})
  }
  await import('../public/app.js?'+encodeURIComponent(t.name))
  assert.ok(!get('#error').textContent,get('#error').textContent)
  function click(act,value) {
    document.activeElement = {dataset:{act,value}}
    document.click({preventDefault(){},target:{closest:()=>document.activeElement}})
    const html = get('#modal').innerHTML || ''
    get('#year').textContent = html.match(/id="year">(\d{4})/)?.[1]
    return html
  }
  return {get,click}
}

test('The picker includes every month, ignores list filters and sums recorded cents only',async t=>{
  const {get,click} = await openDemo(t)
  click('search')
  get('#search').input({target:{value:'Spotify'}})
  const html = click('month')
  assert.match(html,/31 gastos en 2 meses/)
  assert.match(html,/\$ 730\.820,50/)
  assert.equal(html.match(/data-value="2026-\d\d"\s+aria-label/g).length,12)
  assert.match(html,/Enero 2026 · 17 gastos · \$ 374\.520"\s+style="--share:100%"/)
  assert.match(html,/Febrero 2026 · 14 gastos · \$ 356\.300,50" aria-current="true"/)
  assert.match(html,/Marzo 2026 · Sin gastos/)
  assert.equal(html.match(/--share:/g).length,2)
  assert.doesNotMatch(html,/NaN|Infinity/)
})

test('Browsing years leaves the dashboard unchanged until selecting a month',async t=>{
  const {get,click} = await openDemo(t)
  click('month')
  const prior = click('backYear')
  assert.match(prior,/34 gastos en 2 meses/)
  assert.match(prior,/\$ 797\.030,00/)
  assert.doesNotMatch(prior,/aria-current="true"/)
  assert.equal(document.activeElement,get('[data-act="backYear"]'))
  assert.equal(get('#month').textContent,'Febrero 2026')
  const empty = click('backYear')
  assert.match(empty,/Sin gastos registrados/)
  assert.doesNotMatch(empty,/--share:|NaN|Infinity/)
  assert.match(click('nextYear'),/Diciembre 2025/)
  click('selectMonth','2025-12')
  assert.equal(get('#modal').open,false)
  assert.equal(get('#month').textContent,'Diciembre 2025')
  assert.match(get('#total').innerHTML,/413\.490/)
})

test('Privacy hides amounts, accessible amounts and bar widths across years',async t=>{
  const {get,click} = await openDemo(t)
  get('#privacy').onclick()
  get('#theme').onclick()
  for (const html of [click('month'),click('backYear')]) {
    assert.match(html,/•••••/)
    assert.match(html,/<small>17 gastos<\/small>/)
    assert.doesNotMatch(html,/\$|--share:|730\.820|797\.030/)
  }
  click('close')
  get('#privacy').onclick()
  assert.match(click('month'),/730\.820,50/)
})
