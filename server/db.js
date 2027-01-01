import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

// ignored = fora dos totais (dinheiro que só muda de conta)
const SEED = [
  ['Salário', 0, ['SALARIO']],
  ['Outras receitas', 0, []],
  ['Moradia', 0, ['PRESTACAO HAB', 'IMOVEIS', 'ALUGUEL', 'CONDOMINIO']],
  ['Contas da casa', 0, ['CELESC', 'FIBRA', 'ENERGIA', 'SANEAMENTO', 'TELEFON']],
  ['Mercado', 0, ['MINI MERCADO', 'SUPERMERCADO', 'COOPER ', 'ATACAD']],
  ['Alimentação e lazer', 0, ['CERVEJARIA', 'COCKTAILS', 'SORVETE', 'RESTAURANTE', 'PADARIA', 'SABOR DA TERRA', 'LANCHONETE', 'PIZZARIA']],
  ['Transporte', 0, ['AUTO POSTO', 'UBER', 'ESTACIONAMENTO']],
  ['Saúde', 0, ['FARMACIA', 'DROGARIA', 'CLINICA']],
  ['Seguros', 0, ['TOKIO MARINE', 'SEGURO']],
  ['Outras despesas', 0, []],
  ['Transferência entre contas', 1, []],
]

// Uma função por versão do banco. Nunca altere uma já publicada; acrescente outra.
const MIGRATIONS = [
  (db) => {
    db.exec(`
      CREATE TABLE categories (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        ignored INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE rules (
        id INTEGER PRIMARY KEY,
        pattern TEXT NOT NULL UNIQUE,
        category_id INTEGER NOT NULL REFERENCES categories(id)
      );
      CREATE TABLE transactions (
        id INTEGER PRIMARY KEY,
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        description TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance INTEGER,
        category_id INTEGER REFERENCES categories(id),
        -- lançamentos manuais têm balance NULL e por isso nunca colidem
        UNIQUE (date, time, description, amount, balance)
      );
    `)
    const category = db.prepare('INSERT INTO categories (name, ignored) VALUES (?, ?)')
    const rule = db.prepare('INSERT INTO rules (pattern, category_id) VALUES (?, ?)')
    for (const [name, ignored, patterns] of SEED) {
      const { lastInsertRowid } = category.run(name, ignored)
      for (const p of patterns) rule.run(p, lastInsertRowid)
    }
  },

  // Contas: tudo que já existia veio de extratos da Caixa
  (db) => {
    db.exec(`
      CREATE TABLE accounts (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL UNIQUE COLLATE NOCASE,
        type TEXT NOT NULL CHECK (type IN ('bank', 'card'))
      );
      INSERT INTO accounts (id, name, type) VALUES (1, 'Caixa', 'bank');

      CREATE TABLE transactions_new (
        id INTEGER PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        description TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance INTEGER,
        category_id INTEGER REFERENCES categories(id),
        import_key TEXT, -- ver withKeys em statement.js; NULL = lançamento manual
        UNIQUE (account_id, import_key)
      );
      INSERT INTO transactions_new
        SELECT id, 1, date, time, description, amount, balance, category_id,
          CASE WHEN balance IS NOT NULL THEN date || '|' || amount || '|' || balance || '|' ||
            ROW_NUMBER() OVER (PARTITION BY date, amount, balance ORDER BY time, id) END
        FROM transactions;
      DROP TABLE transactions;
      ALTER TABLE transactions_new RENAME TO transactions;
    `)
    const rule = db.prepare(`INSERT INTO rules (pattern, category_id)
      SELECT ?, id FROM categories WHERE name = ? ON CONFLICT DO NOTHING`)
    rule.run('PAGAMENTO DA FATURA', 'Transferência entre contas')
    rule.run('POSTO ', 'Transporte')
    rule.run('- COOPER', 'Mercado')
    rule.run('CARNES', 'Mercado')
    rule.run('GALETERIA', 'Alimentação e lazer')
  },

  // Planilha (mês em que o lançamento é contado), status e fixo.
  // O que já existia vai para a planilha do mês da própria data.
  (db) => {
    db.exec(`
      CREATE TABLE transactions_new (
        id INTEGER PRIMARY KEY,
        account_id INTEGER NOT NULL REFERENCES accounts(id),
        sheet TEXT NOT NULL CHECK (sheet GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'),
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        description TEXT NOT NULL,
        amount INTEGER NOT NULL,
        balance INTEGER,
        category_id INTEGER REFERENCES categories(id),
        status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('pending', 'done')),
        fixed INTEGER NOT NULL DEFAULT 0 CHECK (fixed IN (0, 1)),
        import_key TEXT, -- ver withKeys em statement.js; NULL = lançamento manual
        UNIQUE (account_id, import_key)
      );
      INSERT INTO transactions_new
        (id, account_id, sheet, date, time, description, amount, balance, category_id, import_key)
        SELECT id, account_id, substr(date, 1, 7), date, time, description, amount, balance, category_id, import_key
        FROM transactions;
      DROP TABLE transactions;
      ALTER TABLE transactions_new RENAME TO transactions;
    `)
  },

  // Limite de gasto por planilha, em centavos; NULL = sem limite
  (db) => {
    db.exec('ALTER TABLE categories ADD COLUMN monthly_limit INTEGER CHECK (monthly_limit > 0)')
  },

  // Subcategorias (um nível) e lançamentos gerados a partir dos fixos da planilha anterior
  (db) => {
    db.exec(`
      ALTER TABLE categories ADD COLUMN parent_id INTEGER REFERENCES categories(id);
      ALTER TABLE transactions ADD COLUMN generated INTEGER NOT NULL DEFAULT 0 CHECK (generated IN (0, 1));
    `)
  },

  // opening = 1: saldo anterior da conta, fora dos totais; no máximo um por conta e planilha
  (db) => {
    db.exec(`
      ALTER TABLE transactions ADD COLUMN opening INTEGER NOT NULL DEFAULT 0 CHECK (opening IN (0, 1));
      CREATE UNIQUE INDEX one_opening ON transactions (account_id, sheet) WHERE opening = 1;
    `)
  },
]

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON')
  const { user_version: version } = db.prepare('PRAGMA user_version').get()
  if (version > MIGRATIONS.length) throw new Error('O banco foi criado por uma versão mais nova do app.')
  if (version > 0 && version < MIGRATIONS.length) {
    const backup = `${path}.v${version}.bak`
    if (!existsSync(backup)) db.prepare('VACUUM INTO ?').run(backup)
  }
  for (let v = version; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      MIGRATIONS[v](db)
      db.exec(`PRAGMA user_version = ${v + 1}`)
    })
  }
  return db
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
