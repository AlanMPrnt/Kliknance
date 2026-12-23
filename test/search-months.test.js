import test from 'node:test'
import assert from 'node:assert/strict'
import { dateKey, shiftMonth } from '../public/model.js'

// Exercise the app's real demo data, event handlers and markup without a browser dependency.
async function openDemo(t) {
  const nodes = new Map()
  const get = key => {
    if (!nodes.has(key)) nodes.set(key,{
      dataset:{},classList:{toggle(){}},innerHTML:'',
      querySelector:get,querySelectorAll:()=>[],setAttribute(){},
      addEventListener(name,handler){ this[name] = handler },
      showModal(){ this.open = true },close(){ this.open = false },
      focus(){ document.activeElement = this }
    })
    return nodes.get(key)
  }
  const globals = {
    document:Object.assign(get('document'),{documentElement:get('html')}),
    window:get('window'),location:{search:'?demo',hash:'#resumen'},
    localStorage:{},ResizeObserver:class { observe(){} }
  }
  for (const [key,value] of Object.entries(globals)) {
    globalThis[key] = value
    t.after(()=>{ delete globalThis[key] })
  }
  await import('../public/app.js?'+encodeURIComponent(t.name))
  assert.ok(!get('#error').textContent,get('#error').textContent)
  const click = (act,value) => document.click({
    preventDefault(){},target:{closest:()=>({dataset:{act,value}})}
  })
  const query = value => {
    get('#search').input({target:{value}})
    return get('#results').innerHTML
  }
  click('search')
  return {get,click,query}
}

test('Search across months groups by period, excludes this month and keeps the query',async t=>{
  const {get,click,query} = await openDemo(t)
  const current = dateKey().slice(0,7)
  assert.doesNotMatch(query('   '),/otherMonths/)
  assert.match(query('CAFE'),/Buscar en otros meses/)
  click('otherMonths')
  const html = get('#modal').innerHTML
  const keys = [...html.matchAll(/data-act="openMatches" data-value="([^"]+)"/g)].map(m=>m[1])
  assert.deepEqual(keys,[1,2,3].map(n=>shiftMonth(current,-n)))
  assert.match(html,/3 gastos/)
  assert.match(html,/47\.100,00/)
  click('openMatches',keys[0])
  assert.equal(get('#modal').open,false)
  assert.equal(document.activeElement,get('#search'))
  assert.match(get('#view').innerHTML,/value="CAFE"/)
  assert.match(get('#view').innerHTML,/Café y medialunas/)
  assert.doesNotMatch(get('#view').innerHTML,/Supermercado/)
  click('next')
  assert.doesNotMatch(get('#view').innerHTML,/id="search"/)
})

test('Other months are searchable from empty results and respect privacy and escaped text',async t=>{
  const {get,click,query} = await openDemo(t)
  click('next')
  click('search')
  get('#privacy').onclick()
  assert.match(query('café'),/Buscar en otros meses/)
  click('otherMonths')
  assert.match(get('#modal').innerHTML,/•••••/)
  assert.doesNotMatch(get('#modal').innerHTML,/\$|4\.800|47\.100/)
  click('close')
  query('<b>gasto</b>')
  click('otherMonths')
  assert.match(get('#modal').innerHTML,/&lt;b&gt;gasto&lt;\/b&gt;/)
  assert.match(get('#modal').innerHTML,/No hay coincidencias/)
  assert.doesNotMatch(get('#modal').innerHTML,/openMatches/)
})

test('Switching periods keeps category and method but drops the exact day',async t=>{
  const {get,click,query} = await openDemo(t)
  query('a')
  click('filters')
  const fields = new FormData()
  fields.set('category','Comida')
  fields.set('method','Débito')
  fields.set('date',dateKey())
  t.mock.method(globalThis,'FormData',function(){ return fields })
  await get('form').onsubmit({preventDefault(){}})
  click('otherMonths')
  assert.match(get('#modal').innerHTML,/Comida · Débito · Se busca en todos los días/)
  assert.match(get('#modal').innerHTML,/47\.100,00/)
  click('openMatches',shiftMonth(dateKey().slice(0,7),-1))
  const html = get('#view').innerHTML
  assert.match(html,/Comida · Débito <svg/)
  assert.match(html,/3 gastos · \$ 47\.100,00/)
  assert.doesNotMatch(html,/Viaje en Uber|Supermercado|Cena con amigos/)
})
