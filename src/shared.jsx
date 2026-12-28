export const today = () => new Date().toLocaleDateString('sv-SE') // AAAA-MM-DD local

export const STATUS = { pending: 'Pendente', done: 'Concluído' }

export const CategoryOptions = ({ categories }) => categories.map((c) => (
  <option key={c.id} value={c.id}>{c.name}{c.ignored ? ' (fora dos totais)' : ''}</option>
))
