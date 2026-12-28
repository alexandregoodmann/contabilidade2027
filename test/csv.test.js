import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseCsv } from '../server/csv.js'
import { parseMoney } from '../server/format.js'

const fixture = readFileSync(new URL('./fixtures/extrato.csv', import.meta.url), 'utf8')

test('converte valores em centavos', () => {
  assert.equal(parseMoney('-R$ 1.234,56'), -123456)
  assert.equal(parseMoney('R$ 0,29'), 29)
  assert.throws(() => parseMoney('R$ 12.34'), /valor inválido/)
})

test('ordena cronologicamente, inclusive no mesmo segundo', () => {
  const { rows, balanceBreaks } = parseCsv(fixture)
  assert.equal(balanceBreaks, 0)
  assert.deepEqual(rows.map((r) => r.balance), [600000, 405050, 400000, 390000, 388000])
  assert.equal(rows[0].date, '2027-01-05')
})

test('detecta lançamento faltando pela sequência de saldos', () => {
  const lines = fixture.split('\n')
  lines.splice(2, 1)
  assert.equal(parseCsv(lines.join('\n')).balanceBreaks, 1)
})

test('aceita BOM e CRLF; recusa arquivo inválido indicando a linha', () => {
  assert.equal(parseCsv('\uFEFF' + fixture.replaceAll('\n', '\r\n')).rows.length, 5)
  assert.throws(() => parseCsv('a;b\n1;2'), /Cabeçalho/)
  assert.throws(() => parseCsv(fixture.replace('31/01/27', '31/02/27')), /Linha 3: data inválida/)
})
