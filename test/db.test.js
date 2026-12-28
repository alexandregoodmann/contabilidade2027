import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { openDb } from '../server/db.js'

test('migra banco da versão 1 preservando os lançamentos e guardando cópia', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'contabilidade-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const path = join(dir, 'a.db')
  const old = new DatabaseSync(path)
  old.exec(`
    CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, ignored INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE rules (id INTEGER PRIMARY KEY, pattern TEXT NOT NULL UNIQUE, category_id INTEGER NOT NULL REFERENCES categories(id));
    CREATE TABLE transactions (id INTEGER PRIMARY KEY, date TEXT NOT NULL, time TEXT NOT NULL, description TEXT NOT NULL,
      amount INTEGER NOT NULL, balance INTEGER, category_id INTEGER REFERENCES categories(id),
      UNIQUE (date, time, description, amount, balance));
    INSERT INTO categories VALUES (1, 'Transferência entre contas', 1);
    INSERT INTO transactions VALUES
      (5, '2027-01-01', '10:00:00', 'A', -100, 900, 1), (6, '2027-01-01', '11:00:00', 'B', 100, 1000, NULL),
      (7, '2027-01-01', '12:00:00', 'C', -100, 900, NULL), (8, '2027-01-02', '00:00:00', 'Manual', -50, NULL, NULL);
    PRAGMA user_version = 1`)
  old.close()

  const db = openDb(path)
  assert.deepEqual(db.prepare('SELECT id, account_id, sheet, status, fixed, category_id, import_key FROM transactions').all().map((r) => Object.values(r)), [
    [5, 1, '2027-01', 'done', 0, 1, '2027-01-01|-100|900|1'], [6, 1, '2027-01', 'done', 0, null, '2027-01-01|100|1000|1'],
    [7, 1, '2027-01', 'done', 0, null, '2027-01-01|-100|900|2'], [8, 1, '2027-01', 'done', 0, null, null]])
  assert.ok(existsSync(`${path}.v1.bak`))
  db.close()
  openDb(path).close() // abrir de novo não migra outra vez
})
