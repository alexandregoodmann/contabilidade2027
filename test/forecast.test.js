import test from 'node:test'
import assert from 'node:assert/strict'
import { buildForecast } from '../server/forecast.js'

const row = (o) => ({ account_id: 1, type: 'bank', sheet: '2026-12', description: 'X', amount: -100, fixed: 0, manual: 0, ...o })
const card = (o) => row({ account_id: 2, type: 'card', ...o })

test('fixos se repetem por 12 planilhas, virando o ano; variáveis do banco ficam de fora', () => {
  const f = buildForecast([row({ amount: 5000, fixed: 1 }), row({ amount: -2000, fixed: 1 }), row({ amount: -999 })])
  assert.equal(f.base, '2026-12')
  assert.deepEqual([f.months.length, f.months[0].sheet, f.months[11].sheet], [12, '2027-01', '2027-12'])
  for (const m of f.months) assert.deepEqual([m.income, m.fixed, m.installments, m.card], [5000, 2000, 0, 0])
})

test('parcelas seguem até a última, sem contar a mesma compra de faturas anteriores', () => {
  const f = buildForecast([
    card({ sheet: '2026-11', description: 'Loja (parcela 1 de 4)', amount: -301 }),
    card({ description: 'Loja (parcela 2 de 4)', amount: -300, fixed: 1 }), // marcada como fixa: não vira eterna
    card({ description: 'Fim (parcela 3 de 3)', amount: -50 }),
  ])
  assert.deepEqual(f.months.map((m) => m.installments), [300, 300, ...Array(10).fill(0)])
  assert.deepEqual([f.fixed, f.cardAverage], [[], 0])
  assert.deepEqual(f.installments, [{ description: 'Loja', amount: -300, remaining: 2, last: '2027-02' }])
})

test('fatura mais antiga que a base desconta as parcelas já passadas', () => {
  const f = buildForecast([card({ sheet: '2026-11', description: 'Loja (parcela 1 de 4)' }), row({})])
  assert.deepEqual(f.months.map((m) => m.installments).slice(0, 3), [100, 100, 0])
})

test('média do cartão usa até 3 planilhas e ignora fixos, parcelas e créditos', () => {
  const f = buildForecast([
    card({ sheet: '2026-08', amount: -99999 }), card({ sheet: '2026-10', amount: -100 }), card({ sheet: '2026-11', amount: -200 }),
    card({ amount: -600 }), card({ amount: 50 }), card({ amount: -70, fixed: 1 }), card({ description: 'L (parcela 1 de 2)' }),
  ])
  assert.equal(f.cardAverage, 300)
})

test('mês importado sem marcar fixos usa os do mês anterior; manual avulso não muda a base', () => {
  const rows = [row({ sheet: '2026-11', fixed: 1 }), row({}), row({ sheet: '2027-01', manual: 1, fixed: 1, amount: -7, description: 'Novo' })]
  const f = buildForecast(rows)
  assert.deepEqual([f.base, f.months[0].fixed, f.fixed[0].from], ['2026-12', 107, '2026-11'])
  assert.equal(buildForecast(rows, '2027-01').months[0].sheet, '2027-02')
})

test('sem lançamentos', () => assert.deepEqual(buildForecast([]).months, []))

const manual = (o) => row({ sheet: '2027-02', manual: 1, generated: 0, ...o })

test('avulso em planilha futura soma só naquele mês, e nada já lançado conta duas vezes', () => {
  const f = buildForecast([row({ description: 'Aluguel', fixed: 1 }), manual({ description: 'IPVA', amount: -900 }),
    manual({ description: 'ALUGUEL', amount: -130 }), manual({ description: 'Bônus', amount: 50 })])
  assert.deepEqual(f.months.slice(0, 3).map((m) => [m.exists, m.income, m.fixed, m.other]),
    [[false, 0, 100, 0], [true, 50, 0, 1030], [false, 0, 100, 0]])
})

test('planilha gerada vale por inteiro e passa a ser a que se repete; fixo manual novo entra dali em diante', () => {
  const f = buildForecast([row({ description: 'Aluguel', fixed: 1 }), row({ description: 'Academia', fixed: 1, amount: -40 }),
    manual({ sheet: '2027-01', description: 'Aluguel', fixed: 1, generated: 1, amount: -120 }), // Academia foi excluída
    manual({ sheet: '2027-03', description: 'Curso', fixed: 1, amount: -7 })])
  assert.deepEqual(f.months.slice(0, 4).map((m) => m.fixed), [120, 120, 127, 127])
  assert.deepEqual(f.fixed.map((r) => [r.description, r.from]), [['Aluguel', '2027-01'], ['Curso', '2027-03']])
})

test('parcela já lançada não repete a prevista, e compra nova em planilha futura segue até o fim', () => {
  const f = buildForecast([card({ description: 'Loja (parcela 1 de 3)' }),
    card({ sheet: '2027-01', manual: 1, description: 'LOJA (parcela 2 de 3)', amount: -101 }),
    card({ sheet: '2027-02', manual: 1, description: 'TV (parcela 1 de 2)', amount: -50 })])
  assert.deepEqual(f.months.slice(0, 4).map((m) => m.installments), [101, 151, 50, 0])
  assert.deepEqual(f.installments.map((p) => [p.description, p.remaining, p.last]), [['TV', 2, '2027-03'], ['LOJA', 2, '2027-02']])
})

test('fatura importada depois da base substitui a média e encerra a parcela que não veio', () => {
  const f = buildForecast([card({ amount: -80 }), card({ description: 'Loja (parcela 1 de 5)' }), card({ sheet: '2027-01', amount: -30 })], '2026-12')
  assert.deepEqual(f.months.slice(0, 2).map((m) => [m.card, m.other, m.installments]), [[0, 30, 0], [80, 0, 0]])
  assert.deepEqual(f.installments, [])
})
