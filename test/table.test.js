import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_FILTERS, filterRows, sortRows } from '../src/table.js'

const names = { account: new Map(), category: new Map([[1, 'Água'], [2, 'Bar'], [3, 'Zoo']]) }
const row = (id, o) => ({ id, date: '2027-01-01', time: '00:00:00', ...o })
const ids = (rows, column, desc) => sortRows(rows, { column, desc }, names).map((t) => t.id)

test('ordena valores, datas e textos nos dois sentidos', () => {
  const rows = [row(3, { amount: -5, category_id: 3 }), row(2, { amount: 100, category_id: 1 }), row(1, { amount: -20, category_id: 2 })]
  assert.deepEqual(ids(rows, 'amount', false), [1, 3, 2])
  assert.deepEqual(ids(rows, 'amount', true), [2, 3, 1])
  assert.deepEqual(ids(rows, 'category', false), [2, 1, 3]) // acento não vai para o fim
  assert.deepEqual(ids(rows, 'date', true), [3, 2, 1]) // empate segue a ordem do banco
  assert.deepEqual(ids(rows, 'date', false), [1, 2, 3])
})

test('vazios ficam no fim nos dois sentidos', () => {
  const rows = [row(1, { category_id: null }), row(2, { category_id: 1 }), row(3, { category_id: 3 })]
  assert.deepEqual(ids(rows, 'category', false), [2, 3, 1])
  assert.deepEqual(ids(rows, 'category', true), [3, 2, 1])
})

test('filtros se combinam; vazios não restringem', () => {
  const rows = [
    row(1, { description: 'Pão', amount: -5, category_id: null, status: 'done', fixed: 0 }),
    row(2, { description: 'Aluguel', amount: -90, category_id: 12, status: 'pending', fixed: 1, date: '2027-01-10' }),
    row(3, { description: 'Salário', amount: 500, category_id: 1, status: 'done', fixed: 1, date: '2027-01-20' }),
  ]
  const found = (f) => filterRows(rows, { ...NO_FILTERS, ...f }).map((t) => t.id)
  assert.deepEqual(found({}), [1, 2, 3])
  assert.deepEqual(found({ search: ' PAO ' }), [1])
  assert.deepEqual(found({ category: 'null' }), [1])
  assert.deepEqual(found({ category: '1' }), [3])
  assert.deepEqual(found({ type: 'expense' }), [1, 2])
  assert.deepEqual(found({ status: 'pending' }), [2])
  assert.deepEqual(found({ fixed: '0' }), [1])
  assert.deepEqual(found({ from: '2027-01-10', to: '2027-01-20' }), [2, 3])
  assert.deepEqual(found({ fixed: '1', type: 'income' }), [3])
})

test('filtrar pela categoria principal traz as subcategorias', () => {
  const rows = [row(1, { category_id: 1 }), row(2, { category_id: 2 }), row(3, { category_id: null }), row(4, { category_id: 3 })]
  const found = (category) => filterRows(rows, { ...NO_FILTERS, category }, new Map([[2, 1]])).map((t) => t.id)
  assert.deepEqual([found('1'), found('2'), found('null')], [[1, 2], [2], [3]])
})
