import { useEffect, useState } from 'react'
import { api, money, monthName } from './api.js'
import { ForecastColumns } from './Charts.jsx'
import { Card, Tile } from './Dashboard.jsx'

// A ordem é a da pilha e evita cores vizinhas que se confundem; ver style.css
const SERIES = [['card', 'Outras compras no cartão (média)'], ['fixed', 'Gastos fixos'], ['installments', 'Parcelas'], ['other', 'Outros já lançados']]

/** revision muda quando os lançamentos são recarregados */
export function Forecast({ sheets, revision }) {
  const [base, setBase] = useState('') // '' = a que o servidor escolher
  const [withCard, setWithCard] = useState(true)
  const [forecast, setForecast] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    api('GET', `/forecast?${new URLSearchParams({ sheet: base })}`).then(
      (f) => { if (current) { setForecast(f); setError('') } },
      (e) => { if (current) setError(e.message) },
    )
    return () => { current = false }
  }, [base, revision])

  if (error) return <p role="alert">Erro: {error}</p>
  if (!forecast) return <p className="muted">Carregando…</p>
  if (!forecast.base) return <p className="muted">Não há lançamentos que contem nos totais.</p>

  const series = SERIES.filter(([key]) => key !== 'card' || withCard)
  let accumulated = 0
  const months = forecast.months.map((m) => {
    const expense = series.reduce((s, [key]) => s + m[key], 0)
    accumulated += m.income - expense
    return { ...m, expense, net: m.income - expense, accumulated }
  })
  const total = (key) => months.reduce((s, m) => s + m[key], 0)
  const { fixed, installments } = forecast

  return (
    <>
      <div className="filters">
        <label>Prever a partir de
          <select value={forecast.base} onChange={(e) => setBase(e.target.value)}>
            {[...new Set([forecast.base, ...sheets])].sort().reverse().map((s) => <option key={s} value={s}>{monthName(s)}</option>)}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={withCard} onChange={(e) => setWithCard(e.target.checked)} />
          Incluir a média das outras compras no cartão ({money(forecast.cardAverage)} por mês)
        </label>
      </div>

      <div className="tiles">
        <Tile label="Despesas em 12 meses" value={money(total('expense'))} note={`média de ${money(Math.round(total('expense') / months.length))} por mês`} />
        <Tile label="Receitas em 12 meses" value={money(total('income'))} />
        <Tile label="Resultado em 12 meses" value={money(accumulated)} note={accumulated < 0 ? 'Faltaria dinheiro' : 'Antes dos gastos variáveis fora do cartão'} />
        <Tile label="Parcelas a pagar" value={money(total('installments'))}
          note={installments.length ? `a última em ${monthName(installments[0].last)}` : 'nenhuma parcela em aberto'} />
      </div>

      <Card title="Despesas previstas por mês (R$)"
        note="Repete os lançamentos marcados como Fixo e segue as parcelas até a última. Nas planilhas que já existem, usa o que está lançado nelas. Não estima gastos variáveis fora do cartão.">
        <ForecastColumns data={months} series={series} />
      </Card>

      <Card title="Mês a mês">
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Planilha</th><th className="num">Receitas</th>
                {series.map(([key, name]) => <th key={key} className="num">{name}</th>)}
                <th className="num">Total de despesas</th><th className="num">Resultado</th><th className="num">Acumulado</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.sheet}>
                  <td className="nowrap">{monthName(m.sheet)}{m.exists && <small className="exists">com lançamentos</small>}</td><td className="num">{money(m.income)}</td>
                  {series.map(([key]) => <td key={key} className="num">{money(m[key])}</td>)}
                  <td className="num">{money(m.expense)}</td><td className="num">{money(m.net)}</td><td className="num">{money(m.accumulated)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="charts">
        <Card title="Lançamentos fixos usados" note="Para mudar, marque ou desmarque Fixo em Lançamentos.">
          {!fixed.length ? <p className="muted">Nenhum lançamento marcado como fixo.</p> : (
            <div className="scroll">
              <table>
                <thead><tr><th>Descrição</th><th>Planilha</th><th className="num">Por mês</th></tr></thead>
                <tbody>
                  {fixed.map((f, i) => (
                    <tr key={i}><td>{f.description}</td><td className="nowrap">{monthName(f.from)}</td>
                      <td className={`num ${f.amount > 0 ? 'positive' : ''}`}>{f.amount > 0 ? '+' : ''}{money(f.amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Parcelas em aberto">
          {!installments.length ? <p className="muted">Nenhuma parcela em aberto.</p> : (
            <div className="scroll">
              <table>
                <thead><tr><th>Descrição</th><th className="num">Faltam</th><th>Última</th><th className="num">Por mês</th></tr></thead>
                <tbody>
                  {installments.map((p, i) => (
                    <tr key={i}><td>{p.description}</td><td className="num">{p.remaining}</td>
                      <td className="nowrap">{monthName(p.last)}</td><td className="num">{money(p.amount)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  )
}
