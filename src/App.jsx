import { useCallback, useEffect, useRef, useState } from 'react'
import { api, money, monthName, nextSheet } from './api.js'
import { Dashboard, SummaryTiles } from './Dashboard.jsx'
import { AccountDialog, AccountsDialog, CategoriesDialog, CategoryDialog, EntryDialog, ImportDialog } from './Dialogs.jsx'
import { Forecast } from './Forecast.jsx'
import { Transactions } from './Transactions.jsx'
import { Icon } from './shared.jsx'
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
  const [dialog, setDialog] = useState(null) // { kind, file?, account?, category?, entry? }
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
        ...(r.replaced ? [`${r.replaced} lançamento(s) gerados dos fixos foram trocados pelos reais.`] : []),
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

  /** Recarrega mantendo os filtros; se a planilha ficou vazia, vai para a mais recente. */
  const reload = async () => {
    const left = await api('GET', '/sheets')
    const { sheet } = filter
    await load({ ...filter, sheet: !sheet || left.includes(sheet) ? sheet : left[0] ?? '' })
  }

  const edited = (entry, sheet) => run(async () => {
    await reload()
    setNotice(sheet === entry.sheet ? null : { text: `Lançamento movido para a planilha ${monthName(sheet)}.` })
  })

  const remove = (t) => {
    if (!confirm(`Excluir "${t.description}" de ${money(t.amount)}?`)) return
    run(async () => {
      await api('DELETE', `/transactions/${t.id}`)
      await reload()
    })
  }

  const generateNext = () => run(async () => {
    const r = await api('POST', `/sheets/${filter.sheet}/next`)
    await show(r.sheet)
    setNotice({
      text: `${r.created} lançamentos fixos criados como pendentes em ${monthName(r.sheet)}.` +
        (r.present ? ` ${r.present} já estavam lá.` : '') +
        (r.opening === null ? '' : ` Saldo anterior: ${money(r.opening)}.`) + ' Ao importar o extrato ou a fatura, eles são trocados pelos reais.',
    })
  })

  const removeSheet = () => run(async () => {
    const { sheet } = filter
    const all = await api('GET', `/transactions?${new URLSearchParams({ sheet })}`)
    const manual = all.filter((t) => t.manual).length
    if (!confirm(`Excluir a planilha ${monthName(sheet)}?\n\n${all.length} lançamento(s) de todas as contas serão apagados` +
      (manual ? `, ${manual} deles criados no app e que nenhum arquivo traz de volta` : '') + '. Não é possível desfazer.')) return
    const { deleted } = await api('DELETE', `/sheets/${sheet}`)
    await show((await api('GET', '/sheets'))[0] ?? '')
    setNotice({ text: `Planilha ${monthName(sheet)} excluída, com ${deleted} lançamento(s).` })
  })

  if (!sheets) return <main>{notice ? <Notice notice={notice} /> : <p className="muted">Carregando…</p>}</main>

  // sheets vem da mais nova para a mais antiga; em "Todas as planilhas" não há vizinhas
  const position = sheets.indexOf(filter.sheet)
  const older = position < 0 ? undefined : sheets[position + 1]
  const newer = sheets[position - 1]
  const goTo = (sheet) => run(() => load({ ...filter, sheet }))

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
            <div className="sheet-nav">
              <SheetArrow label="Planilha anterior" path="m15 5-7 7 7 7" sheet={older} onGo={goTo} />
              <label>Planilha
                <select value={filter.sheet} onChange={(e) => goTo(e.target.value)}>
                  {sheets.map((s) => <option key={s} value={s}>{monthName(s)}</option>)}
                  <option value="">Todas as planilhas</option>
                </select>
              </label>
              <SheetArrow label="Próxima planilha" path="m9 5 7 7-7 7" sheet={newer} onGo={goTo} />
            </div>
            <label>Conta
              <select value={filter.account} onChange={(e) => run(() => load({ ...filter, account: e.target.value }))}>
                <option value="">Todas as contas</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
            {filter.sheet && (
              <>
                <button onClick={generateNext} title="Copia os lançamentos fixos de todas as contas, como pendentes, e leva o saldo do banco como saldo anterior">
                  Gerar {monthName(nextSheet(filter.sheet))} com os fixos
                </button>
                <button className="danger" onClick={removeSheet}>Excluir planilha</button>
              </>
            )}
          </div>

          <SummaryTiles summary={summary} />

          {page === '#/' ? <Dashboard summary={summary} categories={categories} filter={filter} /> : (
            <Transactions {...{ transactions, accounts, categories, filters, sort }} onFilters={setFilters} onSort={setSort}
              onUpdate={update} onCategorize={categorize} onEdit={(entry) => setDialog({ kind: 'edit', entry })} onRemove={remove} />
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
      {dialog?.kind === 'edit' && (
        <EntryDialog entry={dialog.entry} accounts={accounts} categories={categories} onClose={() => setDialog(null)}
          onSaved={(sheet) => edited(dialog.entry, sheet)} />
      )}
      {dialog?.kind === 'categories' && (
        <CategoriesDialog categories={categories} onClose={() => setDialog(null)} onEdit={(category) => setDialog({ kind: 'category', category })} />
      )}
      {dialog?.kind === 'category' && (
        <CategoryDialog category={dialog.category} categories={categories} onClose={() => setDialog({ kind: 'categories' })} onSaved={() => run(() => load(filter))} />
      )}
    </main>
  )
}

const SheetArrow = ({ label, path, sheet, onGo }) => (
  <button className="icon" aria-label={label} title={sheet ? `${label}: ${monthName(sheet)}` : label} disabled={!sheet} onClick={() => onGo(sheet)}>
    <Icon><path d={path} /></Icon>
  </button>
)

const Notice = ({ notice, onClose }) => (
  <div className={`notice ${notice.error ? 'error' : ''}`} role={notice.error ? 'alert' : 'status'}>
    <span>{notice.error ? 'Erro: ' : ''}{notice.text}</span>
    {notice.action && <button onClick={notice.action.run}>{notice.action.label}</button>}
    {onClose && <button className="ghost" onClick={onClose}>Fechar</button>}
  </div>
)
