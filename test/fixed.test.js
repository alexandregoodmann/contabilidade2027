import test from 'node:test'
import assert from 'node:assert/strict'
import { matchGenerated, nextFixed } from '../server/fixed.js'

const row = (id, o) => ({ id, account_id: 1, date: '2027-01-31', description: 'Loja', amount: -100, ...o })

test('data vai para o último dia do mês curto; iguais são contados um a um', () => {
  const { missing, present } = nextFixed([row(1), row(2), row(3, { amount: 100 })], [row(9, { description: 'LOJA', amount: -70 })])
  assert.equal(present, 1)
  assert.deepEqual(missing.map((r) => [r.amount, r.date]), [[-100, '2027-02-28'], [100, '2027-02-28']])
})

test('troca pelo valor mais próximo, uma vez cada, na mesma conta e com o mesmo sinal', () => {
  const pairs = matchGenerated([row(1, { amount: -500 }), row(2, { amount: -90 })],
    [row(11, { amount: -10 }), row(12, { amount: -95 }), row(13, { amount: -480 }), row(14, { amount: 90 }), row(15, { account_id: 2, amount: -90 })])
  assert.deepEqual(pairs.map(([g, r]) => [g.id, r.id]), [[2, 12], [1, 13]])
})
