export const NO_FILTERS = { search: '', category: '', type: '', status: '', fixed: '', from: '', to: '' }

const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Filtros vazios não restringem; category 'null' = sem categoria; datas inclusivas.
 * parents: subcategoria -> principal; filtrar pela principal traz também as subcategorias.
 */
export function filterRows(rows, { search, category, type, status, fixed, from, to }, parents = new Map()) {
  const term = plain(search.trim())
  return rows.filter((t) =>
    (!term || plain(t.description).includes(term)) &&
    (!category || String(t.category_id) === category || String(parents.get(t.category_id)) === category) &&
    (!type || (type === 'income') === (t.amount > 0)) &&
    (!status || t.status === status) &&
    (!fixed || String(t.fixed) === fixed) &&
    (!from || t.date >= from) &&
    (!to || t.date <= to))
}

// Cada coluna devolve o valor usado na ordenação; null e '' ficam sempre no fim.
const COLUMNS = {
  date: (t) => t.date + t.time,
  account: (t, names) => names.account.get(t.account_id),
  description: (t) => t.description,
  category: (t, names) => names.category.get(t.category_id),
  amount: (t) => t.amount,
  status: (t) => (t.status === 'pending' ? 0 : 1),
  fixed: (t) => (t.fixed ? 0 : 1),
}

const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' })
const compare = (a, b) => (typeof a === 'string' ? collator.compare(a, b) : a - b)

/** rows vem da API do mais novo para o mais antigo; empates mantêm essa ordem (ou a inversa, em data asc). */
export function sortRows(rows, { column, desc }, names) {
  const value = COLUMNS[column]
  const empty = (v) => v === null || v === undefined || v === ''
  const source = column === 'date' && !desc ? rows.toReversed() : rows
  return source.map((t) => [value(t, names), t]).sort(([a], [b]) => {
    if (empty(a) || empty(b)) return empty(a) - empty(b)
    return desc ? compare(b, a) : compare(a, b)
  }).map(([, t]) => t)
}
