import test from 'node:test'
import assert from 'node:assert/strict'

// Use the dates, initial selection and labels rendered by the demo.
function dayGroup(html) {
  const events = {}
  const emit = (name,event)=>events[name]?.forEach(fn=>fn(event))
  const days = [...html.matchAll(/<button\b([^>]*data-value="\d{4}-\d{2}-\d{2}"[^>]*)>/g)].map(([tag])=>({
    tag, dataset:{info:tag.match(/data-info="([^"]+)"/)?.[1]},
    closest(){return this},
    focus(){
      document.activeElement = this
      emit('focusin',{target:this})
    }
  }))
  return {
    days,
    querySelectorAll:()=>days,
    querySelector:selector=>selector === '.column:focus-visible' ? document.activeElement :
      days.find(day=>/\b(selected|today)\b/.test(day.tag)),
    addEventListener(name,fn){(events[name] ??= []).push(fn)},
    stop(){
      assert.equal(days.filter(d=>d.tabIndex===0).length,1)
      return days.findIndex(d=>d.tabIndex===0)
    },
    press(key,options={}){
      const e = {key,target:document.activeElement,preventDefault(){this.handled=true},...options}
      emit('keydown',e)
      return !!e.handled
    },
    emit
  }
}

async function demo(t,hash) {
  t.mock.timers.enable({apis:['Date'],now:new Date(2024,1,14,12).getTime()})
  const nodes = new Map()
  function get(selector) {
    if (!nodes.has(selector)) nodes.set(selector,{
      dataset:{},classList:{toggle(){}},setAttribute(){},scrollIntoView(){},querySelectorAll:()=>[],
      addEventListener(name,fn){this[name]=fn},focus(){document.activeElement=this}
    })
    return nodes.get(selector)
  }
  Object.defineProperty(get('#view'),'innerHTML',{
    set(html){
      this.html = html
      nodes.set('.calendar',html.includes('class="calendar"') ? dayGroup(html) : null)
      nodes.set('.plot',html.includes('class="plot"') ? dayGroup(html) : null)
    }
  })
  const globals = {
    document:Object.assign(get('document'),{querySelector:get,documentElement:get('html')}),
    window:get('window'),localStorage:{},location:{hash,search:'?demo'},
    ResizeObserver:class {observe(){}}
  }
  for (const [name,value] of Object.entries(globals)) {
    globalThis[name] = value
    t.after(()=>{delete globalThis[name]})
  }
  await import('../public/app.js?'+encodeURIComponent(t.name))
  assert.ok(!get('#error').textContent,get('#error').textContent)
  const click = (act,value)=>document.click({preventDefault(){},target:{closest:()=>({dataset:{act,value}})}})
  return {get,click}
}

test('Calendar has one Tab stop, respects leap day and never leaves the selected month',async t=>{
  const {get,click} = await demo(t,'#calendario')
  const grid = get('.calendar')
  assert.equal(grid.days.length,29)
  assert.equal(grid.stop(),13)
  grid.days[13].focus()
  for (const [key,index] of [['ArrowDown',20],['ArrowRight',21],['ArrowUp',14],['ArrowLeft',13],
    ['Home',0],['ArrowLeft',0],['ArrowUp',0],['End',28],['ArrowDown',28],['ArrowRight',28]]) {
    assert.ok(grid.press(key))
    assert.equal(grid.stop(),index)
    assert.equal(document.activeElement,grid.days[index])
  }
  click('next')
  assert.equal(get('.calendar').days.length,31)
  assert.equal(get('.calendar').stop(),0)
})

test('Activity follows focus, preserves native keys and keeps focus on the view switch',async t=>{
  const {get,click} = await demo(t,'#resumen')
  const chart = get('.plot')
  assert.match(chart.days[chart.stop()].tag,/selected/)
  chart.days[6].focus()
  assert.equal(chart.stop(),6)
  assert.ok(chart.press('ArrowRight'))
  assert.equal(chart.stop(),7)
  assert.equal(get('#reading').textContent,chart.days[7].dataset.info)
  chart.emit('pointerover',{target:chart.days[1]})
  chart.emit('pointerleave',{})
  assert.equal(get('#reading').textContent,chart.days[7].dataset.info)
  for (const key of ['Tab','Enter',' ','ArrowDown','ArrowUp']) assert.equal(chart.press(key),false)
  assert.equal(chart.press('ArrowLeft',{altKey:true}),false)
  assert.equal(chart.stop(),7)
  click('cumulative')
  assert.equal(document.activeElement,get('.activity [aria-pressed="true"]'))
  assert.equal(get('.plot').stop(),13)
  click('day','2024-02-14')
  assert.equal(document.activeElement,get('#results .entry'))
  assert.match(get('#view').html,/Café y medialunas/)
  get('#privacy').onclick()
  assert.equal(get('.plot'),null)
})
