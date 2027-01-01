import { day, money } from './api.js'
import { CategoryOptions, Icon, STATUS } from './shared.jsx'
import { NO_FILTERS, filterRows, sortRows } from './table.js'

export function Transactions({ transactions, accounts, categories, filters, onFilters, sort, onSort, onUpdate, onCategorize, onEdit, onRemove }) {
  const accountName = new Map(accounts.map((a) => [a.id, a.name]))
  const categoryName = new Map(categories.map((c) => [c.id, c.label]))
  const parents = new Map(categories.filter((c) => c.parent_id).map((c) => [c.id, c.parent_id]))
  const visible = sortRows(filterRows(transactions, filters, parents), sort, { account: accountName, category: categoryName })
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
              {header('date', 'Data')}
              {header('account', 'Conta')}
              {header('description', 'Descrição')}
              {header('category', 'Categoria')}
              {header('amount', 'Valor', 'num')}
              {header('fixed', 'Fixo', 'center')}
              {header('status', 'Status', 'center')}
              <th className="center">Ações</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((t) => (
              <tr key={t.id}>
                <td className="nowrap">{day(t.date)}</td>
                <td className="nowrap">{accountName.get(t.account_id)}</td>
                <td>{t.description}</td>
                {/* o saldo anterior não é receita nem despesa: sem categoria, fixo ou status */}
                <td>{t.opening ? <span className="muted">Fora dos totais</span> : (
                  <select aria-label={`Categoria de ${t.description}`} value={t.category_id ?? ''} onChange={(e) => onCategorize(t, e.target.value)}>
                    <option value="">Sem categoria</option>
                    <CategoryOptions categories={categories} />
                  </select>
                )}</td>
                <td className={`num ${t.amount > 0 ? 'positive' : ''}`}>{t.amount > 0 ? '+' : ''}{money(t.amount)}</td>
                <td className="center">{!t.opening && (
                  <button className={`icon ${t.fixed ? 'fixed' : ''}`} aria-label={`Fixo: ${t.description}`} aria-pressed={!!t.fixed}
                    title={`${t.fixed ? 'Fixo' : 'Não fixo'} (clique para mudar)`} onClick={() => onUpdate(t, { fixed: !t.fixed })}>
                    <PinIcon filled={!!t.fixed} />
                  </button>
                )}</td>
                <td className="center">{!t.opening && (
                  <button className={`icon ${t.status}`} aria-label={`${STATUS[t.status]}: ${t.description}`}
                    title={`${STATUS[t.status]} (clique para mudar)`}
                    onClick={() => onUpdate(t, { status: t.status === 'done' ? 'pending' : 'done' })}>
                    <StatusIcon status={t.status} />
                  </button>
                )}</td>
                <td className="num">
                  {!t.opening && (
                    <button className="icon" aria-label={`Editar ${t.description}`} title="Editar" onClick={() => onEdit(t)}><EditIcon /></button>
                  )}
                  <button className="icon delete" aria-label={`Excluir ${t.description}`} title="Excluir" onClick={() => onRemove(t)}><TrashIcon /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && <p className="muted">Nenhum lançamento com esses filtros.</p>}
      </div>
    </section>
  )
}

const EditIcon = () => <Icon><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13 7 4 4" /></Icon>
const TrashIcon = () => <Icon><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5" /></Icon>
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
