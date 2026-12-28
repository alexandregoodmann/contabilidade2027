import { day, money } from './api.js'
import { BalanceLine, Bars, Limits, SheetColumns } from './Charts.jsx'

export function Dashboard({ summary, categories, filter }) {
  const { income, expense, pending, balances, byCategory, byAccount, byFixed, bySheet } = summary
  const net = income - expense
  const balance = balances.at(-1)
  const spent = new Map(byCategory.map((c) => [c.id, c.total]))
  const limits = categories.filter((c) => c.monthly_limit && !c.ignored)
    .map((c) => ({ id: c.id, name: c.name, limit: c.monthly_limit, total: spent.get(c.id) ?? 0 }))
  return (
    <>
      <div className="tiles">
        <Tile label="Receitas" value={money(income)} />
        <Tile label="Despesas" value={money(expense)} />
        <Tile label="Resultado" value={money(net)} note={net < 0 ? 'Gastou mais do que recebeu' : 'Recebeu mais do que gastou'} />
        <Tile label="Despesas pendentes" value={money(pending.total)} note={`${pending.count} lançamento(s)`} />
        <Tile label="Saldo no banco" value={balance ? money(balance.balance) : '–'}
          note={balance ? `em ${day(balance.date)}, pelo extrato` : 'sem extrato na planilha'} />
      </div>
      <div className="charts">
        <Card title="Despesas por categoria"><Bars data={byCategory} total={expense} /></Card>
        <Card title="Saldo no fim do dia (R$)"><BalanceLine data={balances} /></Card>
        <Card title="Despesas por conta"><Bars data={byAccount} total={expense} /></Card>
        <Card title="Despesas fixas e variáveis"><Bars data={byFixed} total={expense} /></Card>
      </div>
      <Card title="Limites por categoria">
        {!limits.length ? <p className="muted">Nenhum limite definido. Use o botão Categorias para definir.</p>
          // o limite é de um mês inteiro, somando todas as contas
          : !filter.sheet || filter.account ? <p className="muted">Escolha uma planilha e todas as contas para comparar com os limites.</p>
            : <Limits data={limits} />}
      </Card>
      <Card title="Receitas e despesas por planilha (R$)" note="Últimas 12 planilhas; não muda com o filtro de planilha.">
        <SheetColumns data={bySheet} />
      </Card>
    </>
  )
}

export const Card = ({ title, note, children }) => (
  <section className="card"><h2>{title}{note && <small>{note}</small>}</h2>{children}</section>
)

export const Tile = ({ label, value, note }) => (
  <section className="card tile"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</section>
)
