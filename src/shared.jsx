export const today = () => new Date().toLocaleDateString('sv-SE') // AAAA-MM-DD local

export const STATUS = { pending: 'Pendente', done: 'Concluído' }

export const Icon = ({ children }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)

export const CategoryOptions = ({ categories }) => categories.map((c) => (
  <option key={c.id} value={c.id}>{c.label}{c.ignored ? ' (fora dos totais)' : ''}</option>
))
