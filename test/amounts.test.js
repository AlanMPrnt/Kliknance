import test from 'node:test'
import assert from 'node:assert/strict'
import { amountPaste, parseAmount } from '../public/model.js'
import { example } from '../public/demo.js'

const field = (value='',selectionStart=0,selectionEnd=value.length,maxLength=18) =>
  ({value,selectionStart,selectionEnd,maxLength})

test('Peso labels, nonbreaking spaces and decimal formats preserve cents',()=>{
  for (const text of ['$1.234,56',' $ 1.234,56 ','$\u00a01.234,56','ARS\u202f1234.56',
    'ars1234,56','1234,56 ARS','1.234,56\u00a0ars','\t$ 1.234,56\r\n']) {
    assert.equal(parseAmount(text),123456,text)
    assert.equal(amountPaste(text,field('99,00')),'1.234,56',text)
  }
  assert.equal(amountPaste('ARS 0,01',field()),'0,01')
  assert.equal(amountPaste('$ 1.234',field()),'1.234,00')
  assert.equal(amountPaste('ARS 1.234.567,8',field()),'1.234.567,80')
})

test('Full clipboard is checked before applying the field length limit',()=>{
  assert.equal(amountPaste('ARS 999.999.999,99',field()),'999.999.999,99')
  assert.equal(amountPaste('ARS  999.999.999,99',field()),'999.999.999,99')
  assert.equal(amountPaste('ARS 999.999.999,999',field()),null)
  assert.equal(amountPaste('$ 1.000.000.000',field()),null)
  assert.equal(amountPaste('100,99',field('',0,0,5)),null)
  assert.equal(amountPaste('0',field()),null)
})

test('Mixed currencies, multiple amounts and malformed numbers are rejected',()=>{
  for (const text of ['US$ 23','USD 23','23 USD','U$S 23','€1.234,56','ARS $ 123',
    '$ 123 ARS','-123','$ -2,10','1e4','1,234.56','1.23.456','10\n20','10\t20',
    '10 20','ARS\n12','1.200,00\n$ 150','2+3','12,345','12ARS34','$$23','']) {
    assert.ok(Number.isNaN(parseAmount(text)),text)
    assert.equal(amountPaste(text,field('12,00')),null,text)
  }
})

test('Partial selection replaces only the selected digits and validates the complete value',()=>{
  assert.equal(amountPaste('05',field('1.234,99',6,8)),'05')
  assert.equal(amountPaste('9',field('1.234,99',0,1)),'9')
  assert.equal(amountPaste('9',field('1.234,99',8,8)),null)
  assert.equal(amountPaste('$ 15',field('12,99',0,2)),null)
  assert.equal(amountPaste('1',field('999999999',0,0)),null)
  assert.equal(amountPaste(' ',field('12,99',0,1)),null)
})

test('Amounts copied from the demo round-trip through the ARS formatter',()=>{
  const formatter = new Intl.NumberFormat('es-AR',{style:'currency',currency:'ARS'})
  for (const {cents} of example()) {
    const pasted = amountPaste(formatter.format(cents/100),field())
    assert.equal(parseAmount(pasted),cents)
  }
})
