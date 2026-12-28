import { useEffect, useRef, useState } from 'react'
import { amountText, api, money, monthName, parseAmount } from './api.js'
import { CategoryOptions, STATUS, today } from './shared.jsx'

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))

/** Campos "month" e "year" de um formulário; leia com sheetFrom. */
const SheetFields = ({ sheet = '' }) => (
  <div className="sheet-fields">
    <label>Planilha
      <select name="month" defaultValue={sheet.slice(5)} required>
        <option value="" disabled>Escolha o mês</option>
        {MONTHS.map((m) => <option key={m} value={m}>{monthName(`2000-${m}`).split(' ')[0]}</option>)}
      </select>
    </label>
    <label>Ano<input type="number" name="year" min="2000" max="2099" defaultValue={sheet.slice(0, 4) || today().slice(0, 4)} required /></label>
  </div>
)
const sheetFrom = (form) => `${form.get('year')}-${form.get('month')}`

function Modal({ onClose, children }) {
  const ref = useRef(null)
  useEffect(() => { if (!ref.current.open) ref.current.showModal() }, [])
  return <dialog ref={ref} onClose={onClose}>{children}</dialog>
}

function FormDialog({ title, submit: submitLabel = 'Salvar', busyLabel = 'Salvando…', onSubmit, onClose, children }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await onSubmit(new FormData(e.target))
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <Modal onClose={onClose}>
      <form onSubmit={submit}>
        <h2>{title}</h2>
        {children}
        {error && <p role="alert">Erro: {error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Cancelar</button>
          <button className="primary" disabled={busy}>{busy ? busyLabel : submitLabel}</button>
        </div>
      </form>
    </Modal>
  )
}

const ACCOUNT_TYPES = { bank: 'Conta bancária', card: 'Cartão de crédito' }

const AccountSelect = ({ accounts, defaultValue }) => (
  <label>Conta
    <select name="account" defaultValue={defaultValue} required>
      <option value="" disabled>Escolha a conta</option>
      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({ACCOUNT_TYPES[a.type].toLowerCase()})</option>)}
    </select>
  </label>
)

export function ImportDialog({ file, accounts, onClose, onImported }) {
  return (
    <FormDialog title="Importar arquivo" submit="Importar" busyLabel="Lendo o arquivo…" onClose={onClose} onSubmit={async (f) => {
      const account = accounts.find((a) => String(a.id) === f.get('account'))
      const sheet = sheetFrom(f)
      onImported(await api('POST', `/import?${new URLSearchParams({ account: account.id, sheet })}`, file), account, sheet)
    }}>
      <p className="file">{file.name}</p>
      <AccountSelect accounts={accounts} defaultValue={accounts.length === 1 ? accounts[0].id : ''} />
      <SheetFields />
      <small>Todos os lançamentos do arquivo ficam nesta planilha, inclusive os que já foram importados.</small>
      {/\.pdf$/i.test(file.name) && <small>O extrato da Caixa em PDF é uma imagem; a leitura leva alguns segundos.</small>}
    </FormDialog>
  )
}

export const AccountsDialog = ({ accounts, onClose, onEdit }) => (
  <Modal onClose={onClose}>
    <h2>Contas</h2>
    <ul className="accounts">
      {accounts.map((a) => (
        <li key={a.id}>
          <span>{a.name}<small>{ACCOUNT_TYPES[a.type]}</small></span>
          <button aria-label={`Editar ${a.name}`} onClick={() => onEdit(a)}>Editar</button>
        </li>
      ))}
    </ul>
    <div className="actions">
      <button onClick={onClose}>Fechar</button>
      <button className="primary" onClick={() => onEdit(null)}>Nova conta</button>
    </div>
  </Modal>
)

export const AccountDialog = ({ account, onClose, onSaved }) => (
  <FormDialog title={account ? 'Editar conta' : 'Nova conta'} onClose={onClose} onSubmit={async (f) => {
    const body = { name: f.get('name'), type: f.get('type') }
    await (account ? api('PUT', `/accounts/${account.id}`, body) : api('POST', '/accounts', body))
    onSaved()
  }}>
    <label>Nome<input name="name" maxLength={60} defaultValue={account?.name} required /></label>
    <label>Tipo
      <select name="type" defaultValue={account?.type ?? 'bank'}>
        {Object.entries(ACCOUNT_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </label>
  </FormDialog>
)

export function EntryDialog({ accounts, account, sheet, categories, onClose, onSaved }) {
  return (
    <FormDialog title="Novo lançamento" onClose={onClose} onSubmit={async (f) => {
      const cents = parseAmount(f.get('amount'))
      await api('POST', '/transactions', {
        account_id: Number(f.get('account')), sheet: sheetFrom(f), status: f.get('status'), fixed: f.has('fixed'), date: f.get('date'), description: f.get('description'),
        amount: f.get('type') === 'expense' ? -cents : cents,
        category_id: f.get('category') ? Number(f.get('category')) : null,
      })
      onSaved(sheetFrom(f))
    }}>
      <AccountSelect accounts={accounts} defaultValue={account || (accounts.length === 1 ? accounts[0].id : '')} />
      <SheetFields sheet={sheet || today().slice(0, 7)} />
      <label>Tipo<select name="type"><option value="expense">Despesa</option><option value="income">Receita</option></select></label>
      <label>Data<input type="date" name="date" defaultValue={today()} required /></label>
      <label>Descrição<input name="description" required /></label>
      <label>Valor (R$)<input name="amount" inputMode="decimal" placeholder="0,00" required /></label>
      <label>Categoria<select name="category"><option value="">Sem categoria</option><CategoryOptions categories={categories} /></select></label>
      <label>Status<select name="status"><option value="done">{STATUS.done}</option><option value="pending">{STATUS.pending}</option></select></label>
      <label className="check"><input type="checkbox" name="fixed" /> Fixo</label>
    </FormDialog>
  )
}

export const CategoriesDialog = ({ categories, onClose, onEdit }) => (
  <Modal onClose={onClose}>
    <h2>Categorias</h2>
    <ul className="accounts">
      {categories.map((c) => (
        <li key={c.id}>
          <span>{c.name}<small>{c.ignored ? 'Fora dos totais' : c.monthly_limit ? `Limite de ${money(c.monthly_limit)} por mês` : 'Sem limite'}</small></span>
          <button aria-label={`Editar ${c.name}`} onClick={() => onEdit(c)}>Editar</button>
        </li>
      ))}
    </ul>
    <div className="actions">
      <button onClick={onClose}>Fechar</button>
      <button className="primary" onClick={() => onEdit(null)}>Nova categoria</button>
    </div>
  </Modal>
)

export const CategoryDialog = ({ category, onClose, onSaved }) => (
  <FormDialog title={category ? 'Editar categoria' : 'Nova categoria'} onClose={onClose} onSubmit={async (f) => {
    const limit = f.get('limit').trim()
    const body = { name: f.get('name'), ignored: f.has('ignored'), monthly_limit: limit ? parseAmount(limit) : null }
    await (category ? api('PUT', `/categories/${category.id}`, body) : api('POST', '/categories', body))
    onSaved()
  }}>
    <label>Nome<input name="name" maxLength={60} defaultValue={category?.name} required /></label>
    <label>Limite por mês (R$)
      <input name="limit" inputMode="decimal" placeholder="Sem limite" defaultValue={category?.monthly_limit ? amountText(category.monthly_limit) : ''} />
    </label>
    <label className="check"><input type="checkbox" name="ignored" defaultChecked={!!category?.ignored} /> Fora dos totais</label>
    <small>Use “fora dos totais” para transferências entre contas próprias e pagamento de fatura. O limite não se aplica a essas categorias.</small>
  </FormDialog>
)
