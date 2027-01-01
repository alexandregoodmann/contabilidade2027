# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Personal finance app: imports Caixa bank statements (CSV or PDF) and Mercado Pago card invoices (PDF), categorizes entries and shows monthly totals. UI text is in Brazilian Portuguese.

## Commands

- `npm run dev`: API and Vite (HMR) in one process at http://localhost:3027
- `npm start`: build, then serve `dist/`
- `npm test`: all tests (`node:test`)
- `node --test test/csv.test.js`: one file; add `--test-name-pattern="saldo"` for one test

Env vars: `PORT`, `DB_PATH` (default `data/contabilidade.db`). Use a temporary `DB_PATH` when trying things out; the default file holds the user's real data.

There is no linter. Requires Node 24+.

## Architecture

- One local Node process (`server/index.js`) owns the SQLite file, through the built-in `node:sqlite`, and serves both the API and the React UI.
- There is no login. Safety relies on listening only on 127.0.0.1 and on the Host check in `server/app.js`; keep both.
- `createApp(db)` is separate from `index.js` so tests can run the API against `:memory:`.
- Schema changes go in a new entry at the end of `MIGRATIONS` in `server/db.js`; never edit an existing one, because the user's database already exists. Opening an older database first saves a copy as `<db>.v<N>.bak`.
- `npm run dev` restarts on any change in `server/` and then migrates the default database. Test an unfinished migration on a copy, outside this folder.
- Import: `server/statement.js` detects the format and calls `csv.js`, `caixa-pdf.js` or `mercadopago-pdf.js`. Each returns rows oldest first.
- Caixa PDFs are page images, so they go through OCR (`ocr.js`, tesseract.js with the language model from `node_modules`; nothing leaves the machine). OCR misreads digits: `reconcile` accepts amounts only if one of the readings fits the chain from SALDO ANTERIOR to the last balance, otherwise the whole file is refused. Do not loosen this to make a file import.

- UI: `src/App.jsx` holds data loading and the Planilha/Conta filter shared by the first two pages, chosen by URL hash: `Dashboard.jsx` (charts and category limits, from `/api/summary`; the summary tiles also show above `Transactions.jsx`), `Transactions.jsx` (table; its other filters and the sorting run in the browser, in `table.js`) and `Forecast.jsx` (next 12 planilhas, from `/api/forecast`, with its own base planilha).

## Domain rules

- Money is integer cents everywhere (DB, API, UI state). Expenses are negative. Format only for display.
- Dates are stored as `YYYY-MM-DD`.
- Every entry belongs to one account (`account_id`), of type `bank` or `card`. Statements only import into bank accounts and invoices only into card accounts.
- Every entry belongs to one Planilha (`sheet`, `YYYY-MM`). The user picks it on upload and it is independent of the entry's date; filters and totals use `sheet`, never the date. Any month is valid, so there is no planilha table. Re-uploading a file moves its existing entries to the chosen planilha.
- `status` is `pending` or `done` (imports are `done`) and `fixed` is 0/1. Neither changes the totals.
- `balance` is the bank's balance after the entry; NULL for card and manual entries. Manual entries never change the displayed bank balance.
- Re-importing is safe: `import_key` is unique per account (`withKeys` in `statement.js`). Bank keys leave out time and description so the CSV and the OCR'd PDF of the same period match. A NULL key means a manual entry.
- Manual entries are fully editable. On imported ones the account, date and amount are locked (they must match the bank's balances); `opening` entries are computed and cannot be edited.
- Rows are inserted oldest first, so `id` breaks ties within the same second. For CSV, `server/csv.js` works out the file's order from the running balance and reports gaps in it. An invalid row rejects the whole file.
- Rules match when the normalized description (uppercase, no accents) contains the pattern; the longest pattern wins. They run on import only.
- Categories with `ignored = 1` (transfers between own accounts) are left out of income and expense totals. Card purchases count as expenses, so invoice payments must be in such a category or they count twice.
- `categories.monthly_limit` is cents per planilha across all accounts, NULL for none. It only informs; nothing is blocked.
- `categories.parent_id` makes a subcategory; one level only. Names are unique across all categories. A subcategory copies its parent's `ignored`, and a parent's total and limit include its subcategories.
- `POST /api/sheets/:sheet/next` copies the `fixed` entries to the next planilha as `pending` with `generated = 1` (`server/fixed.js`); running it again only adds what is missing. An import replaces the matching generated entry (same account, sign and normalized description) and keeps its `fixed` and category, so it does not count twice.
- The same action adds one `opening = 1` entry ("Saldo anterior") per bank account with the previous planilha's closing balance (`closingBalance` in `app.js`), and refreshes it when run again. It is left out of every total and of the forecast. In a planilha without a statement it gives the projected balance, shown as "previsto".
- Deleting a planilha deletes its entries in every account.
- Forecast (`server/forecast.js`): per account, `fixed` entries of the latest planilha that has any repeat every month; installments (read from the description) run to their last one, even if marked fixed; other card purchases are a 3-planilha average, shown as an estimate. In later planilhas that already have entries, those entries count and replace the projected ones they match (`keyOf` in `fixed.js`); a generated planilha, or one imported with fixed entries, replaces all the projected fixed ones from then on. Imports set `fixed` only when they replace a generated entry.
- Invoices repeat the purchase date on every installment; installment k is dated k-1 months later.

## Data privacy

`data/`, `*.csv` and `*.pdf` are git-ignored because they hold real financial data. Test fixtures must be fictitious; `test/pdf-helper.js` generates the PDFs.
