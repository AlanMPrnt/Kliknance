import test from 'node:test'
import assert from 'node:assert/strict'
import { amountFilter, matchesAmount, inCurrency, sum, csv } from '../public/model.js'

const amounts = [1, 123455, 123456, 123457, 99999999999]
function filter(...args) {
  const bounds = amountFilter(...args)
  return amounts.filter(cents => matchesAmount(cents, bounds))
}

test('Exact amounts compare integer cents with Argentine formatting', () => {
  for (const input of ['1.234,56','1234.56',' 1234,56 '])
    assert.deepEqual(filter('exact', input), [123456])
  assert.deepEqual(filter('exact', '0,01'), [1])
  assert.deepEqual(filter('exact', '999.999.999,99'), [99999999999])
  assert.deepEqual(filter('exact', '1.234'), [])
})

test('Both endpoints are inclusive and unused inputs have no effect', () => {
  assert.deepEqual(filter('min', '1234,56', '1'), amounts.slice(2))
  assert.deepEqual(filter('max', '1234,56'), amounts.slice(0,3))
  assert.deepEqual(filter('range', '1234,55', '1234,57'), amounts.slice(1,4))
  assert.deepEqual(filter('range', '1234,56', '1234,56'), [123456])
  assert.equal(amountFilter('', '5', '6'), null)
  assert.deepEqual(filter(), amounts)
})

test('Invalid amounts and reversed ranges cannot silently widen a search', () => {
  for (const input of ['', ' ', '0', '-1', '0,001', '1.2.3', '1e3', '1000000000']) {
    assert.throws(() => amountFilter('exact', input), /Ingresá/)
    assert.throws(() => amountFilter('range', input, '10'), /Desde/)
    assert.throws(() => amountFilter('range', '10', input), /Hasta/)
  }
  assert.throws(() => amountFilter('range', '10,01', '10'), /mínimo/)
  assert.throws(() => amountFilter('range', '10'), /Hasta/)
})

test('ARS results include legacy rows and keep the subtotal and CSV in sync', () => {
  const base = {date:'2026-12-01', category:'Comida', method:'Débito', cents:123456}
  const rows = [
    {...base, title:'Café'},
    {...base, title:'Pan', currency:'ARS', cents:123457},
    {...base, title:'Té', currency:'ARS', cents:123458},
    {...base, title:'Otra moneda', currency:'USD'}
  ]
  const ars = inCurrency(rows,'ARS')
  const bounds = amountFilter('range','1.234,56','1.234,57')
  const result = ars.filter(row => matchesAmount(row.cents, bounds))
  assert.equal(sum(result), 246913)
  assert.equal(sum(ars), 370371)
  assert.match(csv(result), /Café/)
  assert.match(csv(result), /Pan/)
  assert.doesNotMatch(csv(result), /Té|Otra moneda/)
})
