import test from 'node:test'
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { readFileSync } from 'node:fs'
import { createApp } from '../server/app.js'
import { openDb } from '../server/db.js'
import { invoicePages, textPdf } from './pdf-helper.js'

const content = readFileSync(new URL('./fixtures/extrato.csv', import.meta.url), 'utf8')

async function start(t) {
  const db = openDb(':memory:')
  const server = createApp(db).listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  t.after(() => { server.closeAllConnections(); server.close(); db.close() })
  const { port } = server.address()
  const api = async (method, path, body) => {
    const res = await fetch(`http://127.0.0.1:${port}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null }
  }
  const upload = async (file, account = 1, sheet = '2027-01') => {
    const res = await fetch(`http://127.0.0.1:${port}/api/import?account=${account}&sheet=${sheet}`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file,
    })
    return { status: res.status, body: await res.json() }
  }
  return { api, port, upload }
}

test('importa, categoriza e não duplica ao reimportar', async (t) => {
  const { api, upload } = await start(t)
  assert.deepEqual((await upload(content)).body,
    { imported: 5, duplicates: 0, moved: 0, replaced: 0, warnings: [] })
  assert.equal((await upload(content)).body.imported, 0)
  assert.deepEqual((await api('GET', '/sheets')).body, ['2027-01']) // inclusive o de 02/02

  const { body } = await api('GET', '/summary?sheet=2027-01')
  assert.equal(body.income, 500000)
  assert.equal(body.expense, 212000)
  assert.deepEqual(body.byCategory.map((c) => [c.name, c.total]), [['Moradia', 194950], ['Sem categoria', 15050], ['Alimentação e lazer', 2000]])
  assert.deepEqual(body.balances.map((b) => b.balance), [600000, 400000, 390000, 388000])
})

test('arquivo com erro não importa nada', async (t) => {
  const { api, upload } = await start(t)
  const r = await upload(content + 'xx;10:00:00;A;R$ 1,00;R$ 1,00\n')
  assert.equal(r.status, 400)
  assert.match(r.body.error, /Linha 7/)
  assert.equal((await api('GET', '/transactions')).body.length, 0)
})

test('regra vale para lançamentos existentes e futuros; transferência sai dos totais', async (t) => {
  const { api, upload } = await start(t)
  await upload(content)
  const transfer = (await api('GET', '/categories')).body.find((c) => c.ignored)
  const description = 'COMPRA CARTAO DEBITO - Loja Exemplo'
  assert.equal((await api('POST', '/rules', { description, category_id: transfer.id })).body.updated, 2)
  assert.equal((await api('GET', '/summary?sheet=2027-01')).body.expense, 196950)
  const next = `Data;Hora;Descricao;Valor;Saldo\n03/02/27;09:00:00;${description};-R$ 1,00;R$ 3.879,00`
  await upload(next, 1, '2027-02')
  assert.equal((await api('GET', '/transactions?sheet=2027-02')).body[0].category_id, transfer.id)
})

test('lançamento manual: cria, categoriza, exclui e valida', async (t) => {
  const { api, upload } = await start(t)
  const entry = { account_id: 1, sheet: '2027-01', date: '2027-01-01', description: 'Feira', amount: -2500 }
  const { status, body } = await api('POST', '/transactions', entry)
  assert.equal(status, 201)
  assert.equal((await api('POST', '/transactions', entry)).status, 201) // iguais são permitidos
  assert.equal((await api('PATCH', `/transactions/${body.id}`, { category_id: 1 })).status, 204)
  assert.equal((await api('DELETE', `/transactions/${body.id}`)).status, 204)
  assert.equal((await api('DELETE', `/transactions/${body.id}`)).status, 404)
  for (const bad of [{ amount: 1.5 }, { amount: 0 }, { date: '2027-02-30' }, { description: ' ' }, { category_id: 999 }, { account_id: 999 }, { account_id: undefined }, { sheet: undefined }, { sheet: '2027-13' }, { status: 'x' }, { fixed: 1 }]) {
    assert.equal((await api('POST', '/transactions', { ...entry, ...bad })).status, 400)
  }
})

test('recusa Host externo', async (t) => {
  const { port } = await start(t)
  const status = await new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: '/api/months', headers: { Host: 'evil.example' } },
      (res) => { res.resume(); resolve(res.statusCode) }).on('error', reject).end()
  })
  assert.equal(status, 403)
})

test('contas: cria, edita e valida', async (t) => {
  const { api, upload } = await start(t)
  const { body: { id } } = await api('POST', '/accounts', { name: 'Cartão', type: 'card' })
  assert.equal((await api('POST', '/accounts', { name: 'cartão', type: 'card' })).status, 400)
  assert.equal((await api('POST', '/accounts', { name: 'CAIXA', type: 'bank' })).status, 400)
  assert.equal((await api('POST', '/accounts', { name: 'X', type: 'outro' })).status, 400)
  assert.equal((await api('PUT', `/accounts/${id}`, { name: 'Mercado Pago', type: 'card' })).status, 204)
  assert.equal((await api('PUT', '/accounts/999', { name: 'Y', type: 'card' })).status, 404)
  await upload(content)
  assert.equal((await api('PUT', '/accounts/1', { name: 'Caixa', type: 'card' })).status, 400)
  assert.equal((await api('PUT', '/accounts/1', { name: 'Caixa CC', type: 'bank' })).status, 204)
})

test('fatura vai para a conta de cartão; pagamento não conta como receita', async (t) => {
  const { api, upload } = await start(t)
  const { body: { id } } = await api('POST', '/accounts', { name: 'Cartão', type: 'card' })
  const pdf = textPdf(invoicePages())
  assert.equal((await upload(pdf, 1)).status, 400)
  assert.equal((await upload(content, id)).status, 400)
  assert.equal((await upload(content, 999)).status, 400)
  assert.equal((await upload(pdf, id)).body.imported, 4)
  assert.equal((await upload(pdf, id)).body.duplicates, 4)
  await upload(content)
  const { body } = await api('GET', `/summary?account=${id}`)
  assert.deepEqual([body.income, body.expense, body.balances], [0, 18000, []])
  assert.equal((await api('GET', '/transactions?account=1')).body.length, 5)
  // regra ignora o número da parcela
  assert.equal((await api('POST', '/rules', { description: 'LOJA PARCELADA (parcela 3 de 3)', category_id: 1 })).body.updated, 1)
})

test('saldo soma as contas bancárias, mantendo o último saldo conhecido de cada uma', async (t) => {
  const { api, upload } = await start(t)
  const { body: { id } } = await api('POST', '/accounts', { name: 'Outro banco', type: 'bank' })
  await upload(content)
  await upload('Data;Hora;Descricao;Valor;Saldo\n15/01/27;09:00:00;PIX;R$ 10,00;R$ 10,00', id)
  await upload('Data;Hora;Descricao;Valor;Saldo\n04/02/27;09:00:00;PIX;-R$ 80,00;R$ 3.800,00', 1, '2027-02')
  const { body } = await api('GET', '/summary?sheet=2027-02')
  assert.deepEqual(body.balances, [{ date: '2027-02-04', balance: 381000 }])
})

test('planilha escolhida no upload vale para todo o arquivo, inclusive o que já existia', async (t) => {
  const { api, upload } = await start(t)
  assert.equal((await upload(content, 1, '')).status, 400)
  assert.equal((await upload(content, 1, '2027-00')).status, 400)
  await upload(content)
  const [first] = (await api('GET', '/transactions')).body
  assert.deepEqual([first.status, first.fixed], ['done', 0])
  await api('PATCH', `/transactions/${first.id}`, { status: 'pending', fixed: true, category_id: 1 })

  assert.deepEqual((await upload(content, 1, '2027-03')).body, { imported: 0, duplicates: 5, moved: 5, replaced: 0, warnings: [] })
  assert.deepEqual((await api('GET', '/sheets')).body, ['2027-03'])
  const after = (await api('GET', '/transactions')).body.find((x) => x.id === first.id)
  assert.deepEqual([after.status, after.fixed, after.category_id], ['pending', 1, 1])
})

test('altera só os campos enviados e recusa valores inválidos', async (t) => {
  const { api, upload } = await start(t)
  await upload(content)
  const [{ id }] = (await api('GET', '/transactions')).body
  assert.equal((await api('PATCH', `/transactions/${id}`, { sheet: '2027-05' })).status, 204)
  const [row] = (await api('GET', '/transactions?sheet=2027-05')).body
  assert.deepEqual([row.id, row.status, row.fixed], [id, 'done', 0])
  for (const bad of [{}, { status: 'x' }, { fixed: 1 }, { sheet: 'Janeiro' }, { amount: 5 }]) {
    assert.equal((await api('PATCH', `/transactions/${id}`, bad)).status, 400)
  }
})

test('edita tudo num manual; num importado, não a conta, a data e o valor', async (t) => {
  const { api, upload } = await start(t)
  await upload(content)
  const [imported] = (await api('GET', '/transactions')).body
  const { body: card } = await api('POST', '/accounts', { name: 'Cartão', type: 'card' })
  const { body: { id } } = await api('POST', '/transactions',
    { account_id: 1, sheet: '2027-01', date: '2027-01-10', description: 'Feira', amount: -5000 })
  const change = { account_id: card.id, sheet: '2027-02', date: '2027-02-03', description: 'Mercado', amount: 7000, status: 'pending', fixed: true, category_id: 1 }
  assert.equal((await api('PATCH', `/transactions/${id}`, change)).status, 204)
  const row = (await api('GET', '/transactions?sheet=2027-02')).body.find((x) => x.id === id)
  for (const [key, value] of Object.entries({ ...change, fixed: 1 })) assert.equal(row[key], value, key)
  for (const bad of [{ amount: 0 }, { amount: 1.5 }, { date: '2027-02-30' }, { description: ' ' }, { account_id: 999 }]) {
    assert.equal((await api('PATCH', `/transactions/${id}`, bad)).status, 400)
  }
  assert.equal((await api('PATCH', '/transactions/99999', change)).status, 404)

  for (const bad of [{ amount: -1 }, { date: '2027-01-01' }, { account_id: card.id }]) {
    assert.equal((await api('PATCH', `/transactions/${imported.id}`, bad)).status, 400)
  }
  assert.equal((await api('PATCH', `/transactions/${imported.id}`, { description: 'Outro nome' })).status, 204)
  assert.equal((await upload(content)).body.imported, 0) // continua sem duplicar

  await api('POST', '/sheets/2027-01/next')
  const opening = (await api('GET', '/transactions?sheet=2027-02')).body.find((x) => x.opening)
  assert.equal((await api('PATCH', `/transactions/${opening.id}`, { amount: 1 })).status, 400)
})

test('resumo do dashboard: por conta, fixas, pendentes e comparação entre planilhas', async (t) => {
  const { api, upload } = await start(t)
  await upload(content)
  const { body: { id } } = await api('POST', '/accounts', { name: 'Cartão', type: 'card' })
  const { body: entry } = await api('POST', '/transactions',
    { account_id: id, sheet: '2027-02', date: '2027-01-31', description: 'Aluguel', amount: -7000, status: 'pending', fixed: true })
  const get = async (q) => (await api('GET', `/summary${q}`)).body

  const all = await get('')
  assert.deepEqual(all.byAccount.map((a) => [a.name, a.total]), [['Caixa', 212000], ['Cartão', 7000]])
  assert.deepEqual(all.byFixed.map((f) => f.total), [7000, 212000])
  assert.deepEqual(all.pending, { total: 7000, count: 1 })
  const sheets = [{ sheet: '2027-01', income: 500000, expense: 212000 }, { sheet: '2027-02', income: 0, expense: 7000 }]
  assert.deepEqual(all.bySheet, sheets)
  const january = await get('?sheet=2027-01')
  assert.deepEqual([january.bySheet, january.pending.count], [sheets, 0])
  assert.deepEqual((await get(`?account=${id}`)).bySheet, [sheets[1]])

  const transfer = (await api('GET', '/categories')).body.find((c) => c.ignored)
  await api('PATCH', `/transactions/${entry.id}`, { category_id: transfer.id })
  assert.deepEqual((await get('')).pending, { total: 0, count: 0 })
})

test('categorias: edita nome, limite e fora dos totais', async (t) => {
  const { api, upload } = await start(t)
  await upload(content)
  const { body: { id } } = await api('POST', '/categories', { name: 'Lazer', monthly_limit: 50000 })
  const get = async () => (await api('GET', '/categories')).body.find((c) => c.id === id)
  assert.deepEqual(await get(), { id, name: 'Lazer', label: 'Lazer', ignored: 0, monthly_limit: 50000, parent_id: null })
  assert.equal((await api('PUT', `/categories/${id}`, { name: 'LAZER', ignored: true, monthly_limit: null })).status, 204)
  assert.deepEqual(await get(), { id, name: 'LAZER', label: 'LAZER', ignored: 1, monthly_limit: null, parent_id: null })
  for (const bad of [{ name: ' ' }, { name: 'moradia' }, { monthly_limit: 0 }, { monthly_limit: 1.5 }, { monthly_limit: '5' }, { ignored: 1 }]) {
    assert.equal((await api('PUT', `/categories/${id}`, { name: 'Lazer', ...bad })).status, 400)
  }
  assert.equal((await api('PUT', '/categories/999', { name: 'Y' })).status, 404)
})

test('previsão deixa de fora as categorias fora dos totais', async (t) => {
  const { api } = await start(t)
  const transfer = (await api('GET', '/categories')).body.find((c) => c.ignored)
  const entry = { account_id: 1, sheet: '2027-01', date: '2027-01-01', description: 'Aluguel', amount: -7000, fixed: true }
  await api('POST', '/transactions', entry)
  await api('POST', '/transactions', { ...entry, description: 'Fatura', category_id: transfer.id })
  const { body } = await api('GET', '/forecast?sheet=2027-01')
  assert.deepEqual([body.months[0].sheet, body.months[0].fixed], ['2027-02', 7000])
  assert.equal((await api('GET', '/forecast?sheet=2027-13')).status, 400)
})

test('subcategorias: um nível, somam na principal e seguem o fora dos totais dela', async (t) => {
  const { api } = await start(t)
  const list = async () => (await api('GET', '/categories')).body
  const home = (await list()).find((c) => c.name === 'Moradia')
  const { body: { id } } = await api('POST', '/categories', { name: 'Aluguel', parent_id: home.id })
  const all = await list()
  assert.deepEqual(all[all.findIndex((c) => c.id === home.id) + 1].label, 'Moradia › Aluguel')
  const put = async (target, body) => (await api('PUT', `/categories/${target}`, body)).status
  assert.equal((await api('POST', '/categories', { name: 'X', parent_id: id })).status, 400) // sub de sub
  assert.equal((await api('POST', '/categories', { name: 'X', parent_id: 999 })).status, 400)
  assert.equal(await put(home.id, { name: 'Moradia', parent_id: home.id }), 400)
  assert.equal(await put(home.id, { name: 'Moradia', parent_id: 1 }), 400) // já tem subs

  const entry = { account_id: 1, sheet: '2027-01', date: '2027-01-01', description: 'A', amount: -100 }
  await api('POST', '/transactions', { ...entry, category_id: home.id })
  await api('POST', '/transactions', { ...entry, category_id: id, amount: -300 })
  const summary = async () => (await api('GET', '/summary')).body
  assert.deepEqual((await summary()).byCategory,
    [{ id: home.id, name: 'Moradia', total: 400, subs: [{ id, name: 'Aluguel', total: 300 }] }])
  assert.equal(await put(home.id, { name: 'Moradia', ignored: true }), 204)
  assert.equal((await summary()).expense, 0)
  assert.equal(await put(id, { name: 'Aluguel', ignored: false, parent_id: home.id }), 204)
  assert.equal((await list()).find((c) => c.id === id).ignored, 1)
})

test('gera a planilha seguinte com os fixos, sem repetir, e a importação troca pelos reais', async (t) => {
  const { api, upload } = await start(t)
  const fixed = { account_id: 1, sheet: '2026-12', date: '2026-12-31', fixed: true }
  assert.equal((await api('POST', '/sheets/2026-12/next')).status, 400)
  const shop = 'COMPRA CARTAO DEBITO - Loja Exemplo'
  await api('POST', '/transactions', { ...fixed, description: shop, amount: -9000, category_id: 8 })
  await api('POST', '/transactions', { ...fixed, description: 'Curso (parcela 1 de 2)', amount: -500 })
  await api('POST', '/transactions', { ...fixed, description: 'Fim (parcela 2 de 2)', amount: -500 })
  await api('POST', '/transactions', { ...fixed, description: 'Variável', amount: -1, fixed: false })

  assert.deepEqual((await api('POST', '/sheets/2026-12/next')).body, { sheet: '2027-01', created: 2, present: 0, opening: null })
  assert.deepEqual((await api('POST', '/sheets/2026-12/next')).body, { sheet: '2027-01', created: 0, present: 2, opening: null })
  const january = async () => (await api('GET', '/transactions?sheet=2027-01')).body
  assert.deepEqual((await january()).map((r) => [r.description, r.date, r.status, r.fixed]).sort(),
    [[shop, '2027-01-31', 'pending', 1], ['Curso (parcela 2 de 2)', '2027-01-31', 'pending', 1]])

  assert.equal((await upload(content)).body.replaced, 1)
  const rows = await january()
  assert.equal(rows.length, 6) // 5 do extrato e a parcela que não veio nele
  assert.deepEqual(rows.filter((r) => r.fixed && !r.generated).map((r) => [r.description, r.status, r.category_id]), [[shop, 'done', 8]])
  assert.equal((await upload(content)).body.replaced, 0)
  assert.deepEqual((await api('POST', '/sheets/2026-12/next')).body.created, 0) // o real também conta como presente
})

test('exclui só a planilha pedida', async (t) => {
  const { api, upload } = await start(t)
  await upload(content)
  await api('POST', '/transactions', { account_id: 1, sheet: '2027-02', date: '2027-02-01', description: 'A', amount: -1 })
  assert.equal((await api('DELETE', '/sheets/2027-13')).status, 400)
  assert.deepEqual((await api('DELETE', '/sheets/2027-01')).body, { deleted: 5 })
  assert.equal((await api('DELETE', '/sheets/2027-01')).status, 404)
  assert.deepEqual((await api('GET', '/sheets')).body, ['2027-02'])
  assert.equal((await upload(content)).body.imported, 5) // pode importar de novo
})

test('saldo anterior: vem do extrato ou do saldo previsto, fica fora dos totais e é atualizado', async (t) => {
  const { api, upload } = await start(t)
  await upload(content) // termina em 3.880,00; sem fixos
  const next = async (sheet) => (await api('POST', `/sheets/${sheet}/next`)).body
  const summary = async (sheet) => (await api('GET', `/summary?sheet=${sheet}`)).body
  assert.deepEqual(await next('2027-01'), { sheet: '2027-02', created: 0, present: 0, opening: 388000 })
  const [row] = (await api('GET', '/transactions?sheet=2027-02')).body
  assert.deepEqual([row.description, row.date, row.amount, row.opening, row.account_id], ['Saldo anterior', '2027-02-01', 388000, 1, 1])

  await api('POST', '/transactions', { account_id: 1, sheet: '2027-02', date: '2027-02-05', description: 'Aluguel', amount: -100000, fixed: true })
  const february = await summary('2027-02')
  assert.deepEqual([february.income, february.expense, february.balances, february.projected], [0, 100000, [], 288000])
  assert.equal(february.bySheet.at(-1).income, 0)
  assert.equal((await summary('2027-01')).projected, null)
  assert.equal((await next('2027-02')).opening, 288000)
  assert.equal((await api('GET', '/forecast')).body.months[0].income, 0)

  await upload('Data;Hora;Descricao;Valor;Saldo\n03/02/27;23:00:00;PIX;-R$ 80,00;R$ 3.800,00')
  assert.equal((await next('2027-01')).opening, 380000)
  assert.equal((await api('GET', '/transactions?sheet=2027-02')).body.filter((r) => r.opening).length, 1)
})
