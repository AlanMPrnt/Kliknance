import test from 'node:test'
import assert from 'node:assert/strict'
import { dateKey } from '../public/model.js'

// Exercise the actual demo handlers, with only the DOM controls used by the dialogs.
async function demo(t) {
  const nodes = new Map()
  const get = key=>{
    if (!nodes.has(key)) nodes.set(key,{
      dataset:{},classList:{toggle(){}},open:false,
      setAttribute(){},focus(){},select(){},querySelector:get,querySelectorAll:()=>[],
      addEventListener(name,fn){this[name]=fn},
      removeEventListener(name,fn){if (this[name]===fn) delete this[name]},
      showModal(){this.open=true},
      close(value){this.open=false; if (value) this.returnValue=value; this.onclose?.()}
    })
    return nodes.get(key)
  }
  const globals = {
    window:get('window'),document:Object.assign(get('document'),{documentElement:get('html')}),
    localStorage:{},location:{search:'?demo',hash:'#resumen'},ResizeObserver:class {observe(){}}
  }
  for (const [key,value] of Object.entries(globals)) {
    globalThis[key] = value
    t.after(()=>{delete globalThis[key]})
  }
  await import('../public/app.js?'+encodeURIComponent(t.name))
  assert.ok(!get('#error').textContent,get('#error').textContent)
  const modal = get('#modal'), prompt = get('#discard'), form = get('form')
  const click = (act,value)=>document.click({preventDefault(){},target:{closest:()=>({dataset:{act,value}})}})
  const fields = values=>{
    form.elements = Object.fromEntries(Object.entries(values).map(([name,value])=>
      [name,{name,value,dataset:{},focus(){},select(){}}]))
    form.querySelectorAll = ()=>Object.values(form.elements)
    return form.elements
  }
  const event = ()=>({preventDefault(){this.prevented=true}})
  const escape = ()=>{
    const e = event()
    modal.cancel(e)
    if (!e.prevented) modal.close()
  }
  const reload = ()=>{
    const e = event()
    window.beforeunload?.(e)
    return !!e.prevented
  }
  return {modal,prompt,click,escape,fields,reload,form,get}
}

test('Cancel, Escape and reload protect edited values until explicitly discarded',async t=>{
  const {modal,prompt,click,escape,fields,reload} = await demo(t)
  const {amount,title} = fields({amount:'',title:'',date:dateKey()})
  click('new')
  assert.equal(reload(),false)
  amount.value = '1.234,56'
  title.value = 'Almacén'
  assert.equal(reload(),true)
  click('close')
  assert.ok(prompt.open && modal.open)
  prompt.close('keep')
  assert.ok(modal.open)
  assert.equal(amount.value,'1.234,56')
  assert.equal(title.value,'Almacén')
  escape()
  assert.ok(prompt.open)
  prompt.close() // Escape on the confirmation keeps editing.
  assert.ok(modal.open)
  click('close')
  prompt.close('discard')
  assert.equal(modal.open,false)
  assert.equal(window.beforeunload,undefined)
})

test('Unchanged, reverted and filter forms close without a prompt',async t=>{
  const {modal,prompt,click,escape,fields,reload} = await demo(t)
  const {amount} = fields({amount:'9.000,00'})
  click('budget')
  amount.value = '90'
  assert.ok(reload())
  amount.value = '9.000,00'
  escape()
  assert.ok(!modal.open && !prompt.open)
  const {category} = fields({category:''})
  click('filters')
  category.value = 'Hogar'
  assert.equal(reload(),false)
  click('close')
  assert.ok(!modal.open && !prompt.open)
})

test('Shortcuts and changes to a payment method are detected without typing',async t=>{
  const {modal,prompt,click,fields,reload} = await demo(t)
  fields({amount:'',title:'',method:'Débito',category:'Comida'})
  click('new')
  click('repeat','14')
  assert.ok(reload())
  click('close')
  prompt.close('discard')
  const {method} = fields({amount:'29.500,00',method:'Transferencia'})
  click('pay','1')
  method.value = 'Crédito'
  click('close')
  assert.ok(prompt.open)
  prompt.close() // A previous discard must not be reused.
  assert.ok(modal.open)
})

test('Successful save closes directly, validation errors keep protection',async t=>{
  const {modal,prompt,click,fields,reload,form,get} = await demo(t)
  const inputs = fields({amount:'',title:'',method:'Débito',category:'Comida',date:dateKey()})
  t.mock.method(globalThis,'FormData',function(){
    return Object.values(inputs).map(({name,value})=>[name,value])
  })
  t.mock.method(globalThis,'setTimeout',()=>0)
  click('new')
  inputs.title.value = 'Helado'
  const submit = ()=>form.onsubmit({preventDefault(){},target:form})
  await submit()
  assert.ok(get('#warning').textContent)
  assert.ok(modal.open && reload())
  inputs.amount.value = '3500'
  await submit()
  assert.ok(!modal.open && !prompt.open)
  assert.equal(reload(),false)
  assert.match(get('#view').innerHTML,/Helado/)
})

test('Deleting or copying an edited expense asks before replacing the form',async t=>{
  const {modal,prompt,click,fields,reload} = await demo(t)
  const {title} = fields({amount:'4.800,00',title:'Café y medialunas'})
  click('edit','14')
  title.value = 'Desayuno'
  click('copy','14')
  assert.ok(prompt.open)
  prompt.close('keep')
  assert.match(modal.innerHTML,/Editar gasto/)
  assert.equal(title.value,'Desayuno')
  click('remove','14')
  assert.ok(prompt.open)
  fields({})
  prompt.close('discard')
  assert.match(modal.innerHTML,/¿Eliminar gasto\?/)
  assert.equal(reload(),false)
})
