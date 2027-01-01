import test from 'node:test'
import assert from 'node:assert/strict'
import { expenseDate, yesterdayKey } from '../public/model.js'

test('New expenses follow local today across midnight and a year change', () => {
  const view = {month:'2026-12', followToday:true}
  assert.equal(expenseDate(view,'2026-12-31'), '2026-12-31')
  assert.equal(expenseDate(view,'2027-01-01'), '2027-01-01')
  assert.equal(expenseDate(view,'2027-03-15'), '2027-03-15')
})

test('Explicit months keep their default, including when a future month becomes current', () => {
  const view = {month:'2026-12', followToday:false}
  assert.equal(expenseDate(view,'2027-01-05'), '2026-12-01')
  assert.equal(expenseDate(view,'2026-11-30'), '2026-12-01')
  assert.equal(expenseDate(view,'2026-12-02'), '2026-12-02')
})

test('Calendar and consecutive entry dates take precedence over filters and rollover', () => {
  const view = {month:'2026-12', followToday:true, filtered:'2026-12-17'}
  assert.equal(expenseDate(view,'2027-01-01'), '2026-12-17')
  assert.equal(expenseDate({...view,preset:'2026-12-31'},'2027-01-01'), '2026-12-31')
})

test('Yesterday uses the local calendar without modifying the supplied clock', () => {
  for (const [day, expected] of [
    ['2027-01-01','2026-12-31'], ['2024-03-01','2024-02-29'],
    ['2027-03-01','2027-02-28'], ['2027-05-01','2027-04-30'], ['2027-03-15','2027-03-14']
  ]) {
    for (const time of ['00:05','23:55']) {
      const clock = new Date(day+'T'+time)
      const before = clock.getTime()
      assert.equal(yesterdayKey(clock),expected)
      assert.equal(clock.getTime(),before)
    }
  }
})
