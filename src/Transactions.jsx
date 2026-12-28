import { day, money } from './api.js'
import { CategoryOptions, STATUS } from './shared.jsx'
import { NO_FILTERS, filterRows, sortRows } from './table.js'

export function Transactions({ transactions, accounts, categories, filters, onFilters, sort, onSort, onUpdate, onCategorize, onRemove }) {
  const accountName = new Map(accounts.map((a) => [a.id, a.name]))
  const categoryName = new Map(categories.map((c) => [c.id, c.name]))
  const visible = sortRows(filterRows(transactions, filters), sort, { account: accountName, category: categoryName })
  const header = (column, label, className) => (
    <SortHeader {...{ column, label, className, sort }} onSort={() =>
      onSort({ column, desc: sort.column === column ? !sort.desc : false })} />
  )
  const field = (name) => ({ value: filters[name], onChange: (e) => onFilters({ ...filters, [name]: e.target.value }) })
  const filtered = Object.values(filters).some(Boolean)

  return (
    <section className="card">
      <div className="filters">
        <label>Descrição<input type="search" placeholder="Buscar" {...field('search')} /></label>
        <label>Categoria
          <select {...field('category')}>
            <option value="">Todas</option>
            <option value="null">Sem categoria</option>
            <CategoryOptions categories={categories} />
          </select>
        </label>
        <label>Tipo
          <select {...field('type')}><option value="">Todos</option><option value="income">Receitas</option><option value="expense">Despesas</option></select>
        </label>
        <label>Status
          <select {...field('status')}><option value="">Todos</option><option value="pending">{STATUS.pending}</option><option value="done">{STATUS.done}</option></select>
        </label>
        <label>Fixo
          <select {...field('fixed')}><option value="">Todos</option><option value="1">Fixo</option><option value="0">Não fixo</option></select>
        </label>
        <label>De<input type="date" {...field('from')} /></label>
        <label>Até<input type="date" {...field('to')} /></label>
        <button disabled={!filtered} onClick={() => onFilters(NO_FILTERS)}>Limpar filtros</button>
      </div>
      <p className="muted count">{visible.length} de {transactions.length} lançamentos, soma {money(visible.reduce((s, t) => s + t.amount, 0))}</p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {header('status', 'Status')}
              {header('fixed', 'Fixo')}
              {header('date', 'Data')}
              {header('account', 'Conta')}
              {header('description', 'Descrição')}
              {header('category', 'Categoria')}
              {header('amount', 'Valor', 'num')}
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.map((t) => (
              <tr key={t.id}>
                <td className="center">
                  <button className={`icon ${t.status}`} aria-label={`${STATUS[t.status]}: ${t.description}`}
                    title={`${STATUS[t.status]} (clique para mudar)`}
                    onClick={() => onUpdate(t, { status: t.status === 'done' ? 'pending' : 'done' })}>
                    <StatusIcon status={t.status} />
                  </button>
                </td>
                <td className="center">
                  <button className={`icon ${t.fixed ? 'fixed' : ''}`} aria-label={`Fixo: ${t.description}`} aria-pressed={!!t.fixed}
                    title={`${t.fixed ? 'Fixo' : 'Não fixo'} (clique para mudar)`} onClick={() => onUpdate(t, { fixed: !t.fixed })}>
                    <PinIcon filled={!!t.fixed} />
                  </button>
                </td>
                <td className="nowrap">{day(t.date)}</td>
                <td className="nowrap">{accountName.get(t.account_id)}</td>
                <td>{t.description}</td>
                <td>
                  <select aria-label={`Categoria de ${t.description}`} value={t.category_id ?? ''} onChange={(e) => onCategorize(t, e.target.value)}>
                    <option value="">Sem categoria</option>
                    <CategoryOptions categories={categories} />
                  </select>
                </td>
                <td className={`num ${t.amount > 0 ? 'positive' : ''}`}>{t.amount > 0 ? '+' : ''}{money(t.amount)}</td>
                <td><button className="ghost" aria-label={`Excluir ${t.description}`} onClick={() => onRemove(t)}>Excluir</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && <p className="muted">Nenhum lançamento com esses filtros.</p>}
      </div>
    </section>
  )
}

const Icon = ({ children }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)
const StatusIcon = ({ status }) => (
  <Icon><circle cx="12" cy="12" r="9" /><path d={status === 'done' ? 'm8 12.5 2.7 2.7L16 9.5' : 'M12 7v5l3 2'} /></Icon>
)
const PinIcon = ({ filled }) => (
  <Icon><path d="M12 16v5" /><path fill={filled ? 'currentColor' : 'none'} d="M8 3h8l-1 7 3 3v3H6v-3l3-3z" /></Icon>
)

const SortHeader = ({ column, label, className, sort, onSort }) => {
  const active = sort.column === column
  return (
    <th className={className} aria-sort={active ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button className="sort" onClick={onSort}>{label}<span aria-hidden="true">{active ? (sort.desc ? '▼' : '▲') : ''}</span></button>
    </th>
  )
}
