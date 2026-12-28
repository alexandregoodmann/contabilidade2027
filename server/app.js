import express from 'express'
import { transaction } from './db.js'
import { buildForecast } from './forecast.js'
import { ImportError, baseDescription, isValidDate, normalize } from './format.js'
import { readStatement, withKeys } from './statement.js'

class BadRequest extends Error {}
const check = (ok, message) => { if (!ok) throw new BadRequest(message) }

export function createApp(db) {
  const app = express()

  // A API não tem login: só aceita acesso pela própria máquina (evita DNS rebinding).
  app.use((req, res, next) => {
    if (['localhost', '127.0.0.1'].includes(req.hostname)) return next()
    res.status(403).json({ error: 'Acesso permitido apenas via localhost.' })
  })
  app.use('/api', express.json())

  const categoryExists = (id) =>
    Number.isInteger(id) && !!db.prepare('SELECT 1 FROM categories WHERE id = ?').get(id)

  const getAccount = (id) => {
    const account = Number.isInteger(id) && db.prepare('SELECT * FROM accounts WHERE id = ?').get(id)
    check(account, 'Escolha uma conta.')
    return account
  }

  const isSheet = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s)

  const filters = ({ sheet, account }) => {
    const where = ['1 = 1']
    const args = []
    if (sheet) {
      check(isSheet(sheet), 'Planilha inválida.')
      where.push('t.sheet = ?')
      args.push(sheet)
    }
    if (account) {
      where.push('t.account_id = ?')
      args.push(getAccount(Number(account)).id)
    }
    return [where.join(' AND '), args]
  }

  /** Saldo somado das contas ao fim de cada dia com movimento na planilha. */
  function dailyBalances({ sheet, account }) {
    const [where, args] = filters({ account })
    const rows = db.prepare(`
      SELECT account_id, date, balance FROM (
        SELECT t.account_id, t.date, t.balance,
               ROW_NUMBER() OVER (PARTITION BY t.account_id, t.date ORDER BY t.time DESC, t.id DESC) AS n
        FROM transactions t WHERE ${where} AND t.balance IS NOT NULL
      ) WHERE n = 1 ORDER BY date`).all(...args)
    const current = new Map() // conta -> último saldo conhecido
    const days = new Map()
    for (const r of rows) {
      current.set(r.account_id, r.balance)
      days.set(r.date, [...current.values()].reduce((a, b) => a + b, 0))
    }
    const [inSheet, sheetArgs] = filters({ sheet, account })
    const dates = new Set(db.prepare(`SELECT DISTINCT t.date FROM transactions t WHERE ${inSheet} AND t.balance IS NOT NULL`)
      .all(...sheetArgs).map((r) => r.date))
    return [...days].filter(([date]) => dates.has(date)).map(([date, balance]) => ({ date, balance }))
  }

  const readAccountBody = (body, id = 0) => {
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    check(name && name.length <= 60, 'Informe um nome de até 60 caracteres.')
    check(['bank', 'card'].includes(body.type), 'Tipo de conta inválido.')
    check(!db.prepare('SELECT 1 FROM accounts WHERE name = ? AND id <> ?').get(name, id), 'Já existe uma conta com esse nome.')
    return [name, body.type]
  }

  app.get('/api/accounts', (req, res) => {
    res.json(db.prepare('SELECT * FROM accounts ORDER BY name').all())
  })

  app.post('/api/accounts', (req, res) => {
    const { lastInsertRowid } = db.prepare('INSERT INTO accounts (name, type) VALUES (?, ?)').run(...readAccountBody(req.body))
    res.status(201).json({ id: Number(lastInsertRowid) })
  })

  app.put('/api/accounts/:id', (req, res) => {
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(req.params.id)
    if (!account) return res.status(404).json({ error: 'Conta inexistente.' })
    const [name, type] = readAccountBody(req.body, account.id)
    check(type === account.type ||
      !db.prepare('SELECT 1 FROM transactions WHERE account_id = ? AND import_key IS NOT NULL').get(account.id),
      'Não é possível mudar o tipo de uma conta que já tem lançamentos importados.')
    db.prepare('UPDATE accounts SET name = ?, type = ? WHERE id = ?').run(name, type, account.id)
    res.status(204).end()
  })

  // Planilhas com lançamentos. Qualquer mês/ano é uma planilha válida; não há cadastro.
  app.get('/api/sheets', (req, res) => {
    res.json(db.prepare('SELECT DISTINCT sheet FROM transactions ORDER BY sheet DESC').all().map((r) => r.sheet))
  })

  app.get('/api/categories', (req, res) => {
    res.json(db.prepare('SELECT * FROM categories ORDER BY name').all())
  })

  const readCategoryBody = (body, id = 0) => {
    const { ignored = false, monthly_limit = null } = body ?? {}
    const name = typeof body?.name === 'string' ? body.name.trim() : ''
    check(name && name.length <= 60, 'Informe um nome de até 60 caracteres.')
    check(typeof ignored === 'boolean', 'Valor inválido para fora dos totais.')
    check(monthly_limit === null || (Number.isSafeInteger(monthly_limit) && monthly_limit > 0), 'O limite deve ser maior que zero.')
    check(!db.prepare('SELECT 1 FROM categories WHERE name = ? AND id <> ?').get(name, id), 'Essa categoria já existe.')
    return [name, Number(ignored), monthly_limit]
  }

  app.post('/api/categories', (req, res) => {
    const { lastInsertRowid } = db.prepare('INSERT INTO categories (name, ignored, monthly_limit) VALUES (?, ?, ?)')
      .run(...readCategoryBody(req.body))
    res.status(201).json({ id: Number(lastInsertRowid) })
  })

  app.put('/api/categories/:id', (req, res) => {
    const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(req.params.id)
    if (!category) return res.status(404).json({ error: 'Categoria inexistente.' })
    db.prepare('UPDATE categories SET name = ?, ignored = ?, monthly_limit = ? WHERE id = ?')
      .run(...readCategoryBody(req.body, category.id), category.id)
    res.status(204).end()
  })

  // Próximas 12 planilhas depois da base (sem ela, a última planilha com importação)
  app.get('/api/forecast', (req, res) => {
    const { sheet } = req.query
    check(!sheet || isSheet(sheet), 'Planilha inválida.')
    const rows = db.prepare(`
      SELECT t.account_id, a.type, t.sheet, t.description, t.amount, t.fixed, t.import_key IS NULL AS manual
      FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
      WHERE COALESCE(c.ignored, 0) = 0 ORDER BY t.id`).all()
    res.json(buildForecast(rows, sheet || undefined))
  })

  app.get('/api/summary', (req, res) => {
    const [where, args] = filters(req.query)
    const from = `FROM transactions t LEFT JOIN categories c ON c.id = t.category_id WHERE ${where}`
    const counted = 'AND COALESCE(c.ignored, 0) = 0'
    const totals = db.prepare(`
      SELECT COALESCE(SUM(MAX(t.amount, 0)), 0) AS income,
             COALESCE(-SUM(MIN(t.amount, 0)), 0) AS expense ${from} ${counted}`).get(...args)
    const byCategory = db.prepare(`
      SELECT c.id, COALESCE(c.name, 'Sem categoria') AS name, -SUM(t.amount) AS total
      ${from} ${counted} AND t.amount < 0 GROUP BY c.id ORDER BY total DESC`).all(...args)
    const byAccount = db.prepare(`
      SELECT t.account_id AS id, (SELECT name FROM accounts WHERE id = t.account_id) AS name, -SUM(t.amount) AS total
      ${from} ${counted} AND t.amount < 0 GROUP BY t.account_id ORDER BY total DESC`).all(...args)
    const split = db.prepare(`
      SELECT COALESCE(-SUM(t.amount) FILTER (WHERE t.fixed = 1), 0) AS fixed,
             COALESCE(-SUM(t.amount) FILTER (WHERE t.fixed = 0), 0) AS variable,
             COALESCE(-SUM(t.amount) FILTER (WHERE t.status = 'pending'), 0) AS pending,
             COUNT(*) FILTER (WHERE t.status = 'pending') AS pendingCount
      ${from} ${counted} AND t.amount < 0`).get(...args)
    // Comparação entre planilhas: ignora o filtro de planilha, mas respeita o de conta
    const [allSheets, accountArgs] = filters({ account: req.query.account })
    const bySheet = db.prepare(`
      SELECT t.sheet, SUM(MAX(t.amount, 0)) AS income, -SUM(MIN(t.amount, 0)) AS expense
      FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
      WHERE ${allSheets} ${counted} GROUP BY t.sheet ORDER BY t.sheet DESC LIMIT 12`).all(...accountArgs).reverse()
    res.json({
      ...totals, byCategory, byAccount, bySheet, balances: dailyBalances(req.query),
      byFixed: [{ id: 1, name: 'Fixas', total: split.fixed }, { id: 0, name: 'Variáveis', total: split.variable }],
      pending: { total: split.pending, count: split.pendingCount },
    })
  })

  app.get('/api/transactions', (req, res) => {
    const [where, args] = filters(req.query)
    res.json(db.prepare(`SELECT t.*, t.import_key IS NULL AS manual FROM transactions t WHERE ${where}
      ORDER BY t.date DESC, t.time DESC, t.id DESC`).all(...args))
  })

  app.post('/api/transactions', (req, res) => {
    const { account_id, sheet, date, description, amount, category_id = null, status = 'done', fixed = false } = req.body ?? {}
    getAccount(account_id)
    check(isSheet(sheet), 'Escolha a planilha.')
    check(['pending', 'done'].includes(status), 'Status inválido.')
    check(typeof fixed === 'boolean', 'Valor inválido para fixo.')
    check(typeof date === 'string' && isValidDate(date), 'Data inválida.')
    check(typeof description === 'string' && description.trim(), 'Informe a descrição.')
    check(Number.isSafeInteger(amount) && amount !== 0, 'Valor inválido.')
    check(category_id === null || categoryExists(category_id), 'Categoria inexistente.')
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO transactions (account_id, sheet, date, time, description, amount, category_id, status, fixed)
      VALUES (?, ?, ?, '00:00:00', ?, ?, ?, ?, ?)`)
      .run(account_id, sheet, date, description.trim(), amount, category_id, status, Number(fixed))
    res.status(201).json({ id: Number(lastInsertRowid) })
  })

  app.patch('/api/transactions/:id', (req, res) => {
    const { category_id, sheet, status, fixed } = req.body ?? {}
    const changed = {}
    if (category_id !== undefined) {
      check(category_id === null || categoryExists(category_id), 'Categoria inexistente.')
      changed.category_id = category_id
    }
    if (sheet !== undefined) {
      check(isSheet(sheet), 'Planilha inválida.')
      changed.sheet = sheet
    }
    if (status !== undefined) {
      check(['pending', 'done'].includes(status), 'Status inválido.')
      changed.status = status
    }
    if (fixed !== undefined) {
      check(typeof fixed === 'boolean', 'Valor inválido para fixo.')
      changed.fixed = Number(fixed)
    }
    const columns = Object.keys(changed) // só os nomes fixos acima
    check(columns.length, 'Nada para alterar.')
    const { changes } = db.prepare(`UPDATE transactions SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`)
      .run(...Object.values(changed), req.params.id)
    res.status(changes ? 204 : 404).end()
  })

  app.delete('/api/transactions/:id', (req, res) => {
    const { changes } = db.prepare('DELETE FROM transactions WHERE id = ?').run(req.params.id)
    res.status(changes ? 204 : 404).end()
  })

  // Categoriza todos os lançamentos com a mesma descrição (ou parcelas dela), inclusive os futuros.
  app.post('/api/rules', (req, res) => {
    const { description, category_id } = req.body ?? {}
    check(typeof description === 'string' && description.trim(), 'Informe a descrição.')
    check(categoryExists(category_id), 'Categoria inexistente.')
    const base = baseDescription(description)
    const updated = transaction(db, () => {
      db.prepare(`INSERT INTO rules (pattern, category_id) VALUES (?, ?)
        ON CONFLICT (pattern) DO UPDATE SET category_id = excluded.category_id`)
        .run(normalize(base), category_id)
      const update = db.prepare('UPDATE transactions SET category_id = ? WHERE id = ?')
      const same = db.prepare('SELECT id, description FROM transactions').all()
        .filter((t) => baseDescription(t.description) === base)
      for (const t of same) update.run(category_id, t.id)
      return same.length
    })
    res.json({ updated })
  })

  // O corpo é o próprio arquivo (CSV ou PDF). Todos os lançamentos dele ficam na planilha
  // escolhida; os que já existiam são movidos para ela, sem perder categoria, status ou fixo.
  app.post('/api/import', express.raw({ type: 'application/octet-stream', limit: '20mb' }), async (req, res) => {
    const account = getAccount(Number(req.query.account))
    const { sheet } = req.query
    check(isSheet(sheet), 'Escolha a planilha.')
    check(Buffer.isBuffer(req.body) && req.body.length, 'Envie o arquivo do extrato ou da fatura.')
    const { type, rows, warnings } = await readStatement(req.body)
    check(type === account.type, type === 'card'
      ? `Este arquivo é uma fatura de cartão, mas "${account.name}" é uma conta bancária. Escolha ou crie uma conta do tipo cartão.`
      : `Este arquivo é um extrato bancário, mas "${account.name}" é um cartão. Escolha ou crie uma conta bancária.`)
    // A regra mais específica (padrão mais longo) vence.
    const rules = db.prepare('SELECT * FROM rules ORDER BY length(pattern) DESC').all()
    const insert = db.prepare(`
      INSERT INTO transactions (account_id, sheet, date, time, description, amount, balance, category_id, import_key)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (account_id, import_key) DO NOTHING`)
    const move = db.prepare('UPDATE transactions SET sheet = ? WHERE account_id = ? AND import_key = ? AND sheet <> ?')
    let moved = 0
    const imported = transaction(db, () => withKeys(rows).reduce((n, r) => {
      moved += Number(move.run(sheet, account.id, r.key, sheet).changes)
      const text = normalize(r.description)
      const rule = rules.find((x) => text.includes(x.pattern))
      return n + Number(insert.run(account.id, sheet, r.date, r.time, r.description, r.amount, r.balance, rule?.category_id ?? null, r.key).changes)
    }, 0))
    res.json({ imported, duplicates: rows.length - imported, moved, warnings })
  })

  app.use('/api', (req, res) => res.status(404).json({ error: 'Rota inexistente.' }))
  app.use('/api', (err, req, res, next) => {
    if (err instanceof BadRequest || err instanceof ImportError) return res.status(400).json({ error: err.message })
    if (err.status === 413) return res.status(413).json({ error: 'Arquivo muito grande (máximo 20 MB).' })
    if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: 'Requisição inválida.' })
    console.error(err)
    res.status(500).json({ error: 'Erro interno.' })
  })
  return app
}
