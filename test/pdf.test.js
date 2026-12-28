import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { moneyCandidates, reconcile } from '../server/caixa-pdf.js'
import { readStatement, withKeys } from '../server/statement.js'
import { caixaLines, imagePdf, invoicePages, textPdf } from './pdf-helper.js'

test('Caixa: lê o PDF em imagem igual ao CSV do mesmo período', async () => {
  const { type, rows } = await readStatement(imagePdf([caixaLines]))
  const csv = await readStatement(readFileSync(new URL('./fixtures/extrato.csv', import.meta.url)))
  assert.equal(type, 'bank')
  assert.deepEqual(rows.slice(0, 5), csv.rows)
  assert.deepEqual(rows[5], {
    date: '2027-02-03', time: '09:15:00', description: 'PIX ENVIADO - Beltrano Exemplo', amount: -8000, balance: 380000,
  })
  assert.deepEqual(withKeys(rows).slice(0, 5).map((r) => r.key), withKeys(csv.rows).map((r) => r.key))
})

test('Caixa: recusa o PDF se faltar uma linha', async () => {
  await assert.rejects(readStatement(imagePdf([caixaLines.toSpliced(6, 1)])), /não fecham com os saldos/)
})

test('valores com erro de OCR', () => {
  assert.deepEqual(moneyCandidates('13,738D'), [-1373, -13738])
  assert.deepEqual(moneyCandidates('7.72210C'), [772210])
  assert.deepEqual(moneyCandidates('R$3.315,62C'), [331562])
  assert.deepEqual(moneyCandidates('10,00'), []) // sem D/C o sinal é desconhecido
})

test('conciliação corrige saldo mal lido e recusa o que é ambíguo ou não fecha', () => {
  const ok = (amount, balance) => ({ amounts: [amount], balances: [balance] })
  const rows = [ok(-10, 90), ok(-10, 80), ok(-10, 70), ok(-10, 60), ok(-10, 50)]
  assert.equal(reconcile([100], rows).length, 5)
  assert.equal(reconcile([100], rows.with(1, ok(-10, 85)))[1].balance, 80)
  // duas leituras do valor, só uma fecha
  assert.equal(reconcile([100], rows.with(1, { amounts: [-15, -10], balances: [80] }))[1].amount, -10)
  assert.equal(reconcile([100], rows.with(4, ok(-10, 58))), null) // último saldo não confirmado
  assert.equal(reconcile([100], rows.toSpliced(2, 1)), null) // linha faltando
  assert.equal(reconcile([], rows), null) // sem saldo anterior
  const pair = { amounts: [-10, -20], balances: [] }
  assert.equal(reconcile([100], [ok(-0, 100), ok(-0, 100), ok(-0, 100), ok(-0, 100), ok(-0, 100),
    ok(-0, 100), ok(-0, 100), ok(-0, 100), pair, { amounts: [-10, -20], balances: [70] }]), null) // 10+20 ou 20+10
})

test('Mercado Pago: sinais, parcelas, virada de ano e compras repetidas', async () => {
  const { type, rows, warnings } = await readStatement(textPdf(invoicePages()))
  assert.equal(type, 'card')
  assert.deepEqual(warnings, [])
  assert.deepEqual(rows.map((r) => [r.date, r.description, r.amount]), [
    ['2026-11-30', 'LOJA PARCELADA (parcela 2 de 3)', -10000],
    ['2026-12-14', 'Pagamento da fatura de dezembro/2026', 30000],
    ['2026-12-20', 'LIVRARIA EXEMPLO', -4000],
    ['2026-12-20', 'LIVRARIA EXEMPLO', -4000],
  ])
  assert.equal(new Set(withKeys(rows).map((r) => r.key)).size, 4)
})

test('Mercado Pago: confere totais', async () => {
  await assert.rejects(readStatement(textPdf(invoicePages({ cardTotal: 'R$ 181,00' }))), /não bate com o total/)
  assert.equal((await readStatement(textPdf(invoicePages({ total: 'R$ 190,00' })))).warnings.length, 1)
})

test('recusa PDF desconhecido ou corrompido', async () => {
  await assert.rejects(readStatement(textPdf([[[[42, 'Qualquer coisa']]]])), /não reconhecido/)
  await assert.rejects(readStatement(Buffer.from('%PDF-1.4 lixo')), /Não foi possível abrir/)
})
