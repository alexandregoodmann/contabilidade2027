import { useCallback, useEffect, useRef, useState } from 'react'
import { api, money, monthName } from './api.js'
import { Dashboard } from './Dashboard.jsx'
import { AccountDialog, AccountsDialog, CategoriesDialog, CategoryDialog, EntryDialog, ImportDialog } from './Dialogs.jsx'
import { Forecast } from './Forecast.jsx'
import { Transactions } from './Transactions.jsx'
import { NO_FILTERS } from './table.js'

const PAGES = { '#/': 'Dashboard', '#/lancamentos': 'Lançamentos', '#/previsao': 'Previsão' }
const currentPage = () => (location.hash in PAGES ? location.hash : '#/')

export default function App() {
  const [sheets, setSheets] = useState(null)
  const [filter, setFilter] = useState({ sheet: '', account: '' }) // Dashboard e Lançamentos; a Previsão tem a própria base
  const [accounts, setAccounts] = useState([])
  const [categories, setCategories] = useState([])
  const [summary, setSummary] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [page, setPage] = useState(currentPage)
  const [filters, setFilters] = useState(NO_FILTERS) // só da página Lançamentos
  const [sort, setSort] = useState({ column: 'date', desc: true })
  const [notice, setNotice] = useState(null) // { text, error?, action? }
  const [dialog, setDialog] = useState(null) // { kind, file?, account?, category? }
  const latest = useRef(0)

  const load = useCallback(async (selected) => {
    const request = ++latest.current
    const query = `?${new URLSearchParams(selected)}`
    const [p, a, c, s, t] = await Promise.all([
      api('GET', '/sheets'), api('GET', '/accounts'), api('GET', '/categories'),
      api('GET', `/summary${query}`), api('GET', `/transactions${query}`),
    ])
    if (request !== latest.current) return // o usuário já trocou o filtro
    setSheets(p); setAccounts(a); setCategories(c); setSummary(s); setTransactions(t); setFilter(selected)
  }, [])

  const run = useCallback(async (fn) => {
    try { await fn() } catch (e) { setNotice({ text: e.message, error: true }) }
  }, [])

  useEffect(() => {
    run(async () => load({ sheet: (await api('GET', '/sheets'))[0] ?? '', account: '' }))
  }, [load, run])

  useEffect(() => {
    const onHash = () => setPage(currentPage())
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  /** Mostra a planilha onde algo acabou de entrar, sem filtros que possam escondê-lo. */
  const show = async (sheet) => {
    setFilters(NO_FILTERS)
    await load({ sheet, account: '' })
  }

  const imported = (r, account, sheet) => run(async () => {
    await show(sheet)
    setNotice({
      text: [`${r.imported} lançamentos importados em "${account.name}", planilha ${monthName(sheet)}. ${r.duplicates} já existiam` +
        (r.moved ? `, ${r.moved} deles movidos para esta planilha.` : '.'),
        ...r.warnings.map((w) => `Atenção: ${w}`)].join(' '),
    })
  })

  const categorize = (t, value) => run(async () => {
    const id = value ? Number(value) : null
    await api('PATCH', `/transactions/${t.id}`, { category_id: id })
    await load(filter)
    setNotice(id && {
      text: `Categoria de "${t.description}" alterada.`,
      action: {
        label: 'Aplicar a todos com esta descrição',
        run: () => run(async () => {
          const r = await api('POST', '/rules', { description: t.description, category_id: id })
          await load(filter)
          setNotice({ text: `${r.updated} lançamento(s) categorizados. Os próximos seguirão a mesma regra.` })
        }),
      },
    })
  })

  const update = (t, change) => run(async () => {
    await api('PATCH', `/transactions/${t.id}`, change)
    await load(filter)
    setNotice(null)
  })

  const remove = (t) => {
    if (!confirm(`Excluir "${t.description}" de ${money(t.amount)}?`)) return
    run(async () => {
      await api('DELETE', `/transactions/${t.id}`)
      const left = await api('GET', '/sheets')
      const { sheet } = filter
      await load({ ...filter, sheet: !sheet || left.includes(sheet) ? sheet : left[0] ?? '' })
    })
  }

  if (!sheets) return <main>{notice ? <Notice notice={notice} /> : <p className="muted">Carregando…</p>}</main>

  return (
    <main>
      <header>
        <h1>Contabilidade</h1>
        <nav>
          {Object.entries(PAGES).map(([hash, name]) => (
            <a key={hash} href={hash} aria-current={page === hash ? 'page' : undefined}>{name}</a>
          ))}
        </nav>
        <div className="actions">
          <button onClick={() => setDialog({ kind: 'accounts' })}>Contas</button>
          <button onClick={() => setDialog({ kind: 'categories' })}>Categorias</button>
          <button onClick={() => setDialog({ kind: 'entry' })}>Novo lançamento</button>
          <label className="button primary">
            Importar extrato ou fatura
            <input type="file" accept=".csv,.pdf,text/csv,application/pdf" onChange={(e) => {
              const file = e.target.files[0]
              e.target.value = '' // permite escolher o mesmo arquivo de novo
              if (file) setDialog({ kind: 'import', file })
            }} />
          </label>
        </div>
      </header>

      {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}

      {!sheets.length ? (
        <section className="card empty">
          <h2>Nenhum lançamento ainda</h2>
          <p className="muted">Importe o extrato da Caixa (CSV ou PDF), a fatura do Mercado Pago (PDF) ou crie um lançamento manual.</p>
        </section>
      ) : page === '#/previsao' ? (
        <Forecast sheets={sheets} revision={transactions} />
      ) : (
        <>
          <div className="filters">
            <label>Planilha
              <select value={filter.sheet} onChange={(e) => run(() => load({ ...filter, sheet: e.target.value }))}>
                {sheets.map((s) => <option key={s} value={s}>{monthName(s)}</option>)}
                <option value="">Todas as planilhas</option>
              </select>
            </label>
            <label>Conta
              <select value={filter.account} onChange={(e) => run(() => load({ ...filter, account: e.target.value }))}>
                <option value="">Todas as contas</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          </div>

          {page === '#/' ? <Dashboard summary={summary} categories={categories} filter={filter} /> : (
            <Transactions {...{ transactions, accounts, categories, filters, sort }} onFilters={setFilters} onSort={setSort}
              onUpdate={update} onCategorize={categorize} onRemove={remove} />
          )}
        </>
      )}

      {dialog?.kind === 'import' && (
        <ImportDialog file={dialog.file} accounts={accounts} onClose={() => setDialog(null)} onImported={imported} />
      )}
      {dialog?.kind === 'accounts' && (
        <AccountsDialog accounts={accounts} onClose={() => setDialog(null)} onEdit={(account) => setDialog({ kind: 'account', account })} />
      )}
      {dialog?.kind === 'account' && (
        <AccountDialog account={dialog.account} onClose={() => setDialog({ kind: 'accounts' })} onSaved={() => run(() => load(filter))} />
      )}
      {dialog?.kind === 'entry' && (
        <EntryDialog accounts={accounts} account={filter.account} sheet={filter.sheet} categories={categories} onClose={() => setDialog(null)}
          onSaved={(sheet) => run(() => show(sheet))} />
      )}
      {dialog?.kind === 'categories' && (
        <CategoriesDialog categories={categories} onClose={() => setDialog(null)} onEdit={(category) => setDialog({ kind: 'category', category })} />
      )}
      {dialog?.kind === 'category' && (
        <CategoryDialog category={dialog.category} onClose={() => setDialog({ kind: 'categories' })} onSaved={() => run(() => load(filter))} />
      )}
    </main>
  )
}

const Notice = ({ notice, onClose }) => (
  <div className={`notice ${notice.error ? 'error' : ''}`} role={notice.error ? 'alert' : 'status'}>
    <span>{notice.error ? 'Erro: ' : ''}{notice.text}</span>
    {notice.action && <button onClick={notice.action.run}>{notice.action.label}</button>}
    {onClose && <button className="ghost" onClick={onClose}>Fechar</button>}
  </div>
)
