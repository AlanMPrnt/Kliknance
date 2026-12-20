import test from 'node:test'
import assert from 'node:assert/strict'
import { csv, sum } from '../public/model.js'
import { example } from '../public/demo.js'

const rows = [
  {date:'2026-03-03', title:'Farmacia privada', category:'Salud', method:'Crédito', cents:920051},
  {date:'2026-03-02', title:'Café', category:'Comida', method:'Débito', cents:10099},
  {date:'2026-03-01', title:'Pan', category:'Comida', method:'Efectivo', cents:2}
]

test('Private exports include only counts and keep the same order if spending changes',()=>{
  const expected = '\uFEFFCategoría;Cantidad de gastos\r\nComida;2\r\nSalud;1'
  assert.equal(csv(rows,'counts',true),expected)
  assert.equal(csv(rows,'counts'),expected)
  const changed = rows.map(r=>({...r,cents:1000000-r.cents})).reverse()
  assert.equal(csv(changed,'counts',true),expected)
  assert.equal(csv(rows.map(({category})=>({category})),'counts',true),expected)
})

test('Hidden amounts block every export format except counts, even if explicitly requested',()=>{
  for (const format of [undefined,'summary','detail','unexpected',null])
    assert.throws(()=>csv(rows,format,true),/ocultos/)
  assert.throws(()=>csv(rows,'unexpected'),/Elegí/)
})

test('Summary respects a filtered subset and adds cents before formatting',()=>{
  assert.equal(csv(rows.slice(1),'summary'),
    '\uFEFFCategoría;Cantidad de gastos;Total ARS\r\nComida;2;101,01')
  assert.equal(csv([],'counts'),'\uFEFFCategoría;Cantidad de gastos')
  assert.equal(csv(rows,'detail'),csv(rows))
  assert.match(csv(rows,'detail'),/"Farmacia privada";"Salud";"Crédito";"9200,51"/)
})

test('Demo category totals and counts reconcile without any individual descriptions',()=>{
  const data = example().filter(r=>r.method==='Débito')
  assert.ok(data.length)
  const summary = csv(data,'summary')
  const lines = summary.split('\r\n').slice(1).map(line=>line.split(';'))
  assert.equal(lines.reduce((n,row)=>n+Number(row[1]),0),data.length)
  assert.equal(lines.reduce((n,row)=>n+Number(row[2].replace(',','')),0),sum(data))
  for (const row of data) {
    assert.ok(!summary.includes(row.title))
    assert.ok(!summary.includes(row.date))
    assert.ok(!summary.includes(row.method))
  }
})
