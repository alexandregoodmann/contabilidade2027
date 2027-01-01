import { useEffect, useRef, useState } from 'react'
import { day, money, monthName } from './api.js'

function useWidth() {
  const ref = useRef(null)
  const [width, setWidth] = useState(600)
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(e.contentRect.width))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/** data: [{ id, name, total, subs? }] em centavos; subs são partes do total, na mesma escala */
export function Bars({ data, total }) {
  if (!total) return <p className="muted">Nenhuma despesa no período.</p>
  const max = Math.max(...data.map((d) => d.total))
  return (
    <ul className="bars">
      {data.flatMap((c) => [c, ...(c.subs ?? []).map((s) => ({ ...s, sub: true }))]).map((c) => (
        <li key={c.id ?? 'none'} className={c.sub ? 'sub' : undefined} title={`${c.name}: ${money(c.total)} (${Math.round((c.total / total) * 100)}% das despesas)`}>
          <span className="bar-name">{c.name}</span>
          <span className="bar-track">{c.total > 0 && <span className="bar" style={{ width: `${(c.total / max) * 100}%` }} />}</span>
          <span className="bar-value">{money(c.total)}</span>
        </li>
      ))}
    </ul>
  )
}

/** data: [{ id, name, total, limit }] em centavos; os mais perto do limite primeiro */
export const Limits = ({ data }) => (
  <ul className="bars limits">
    {data.toSorted((a, b) => b.total / b.limit - a.total / a.limit).map((c) => {
      const over = c.total > c.limit
      return (
        <li key={c.id}>
          <span className="bar-name">{c.name}</span>
          <span className="meter"><span className={over ? 'over' : ''} style={{ width: `${Math.min(100, (c.total / c.limit) * 100)}%` }} /></span>
          <span className="bar-value">{money(c.total)} de {money(c.limit)}
            <small>{over ? `⚠ ${money(c.total - c.limit)} acima do limite` : `${money(c.limit - c.total)} disponíveis`}</small></span>
        </li>
      )
    })}
  </ul>
)

function niceTicks(min, max) {
  const raw = (max - min || Math.abs(max) || 100) / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].find((m) => m * pow >= raw) * pow
  const ticks = []
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) ticks.push(v)
  return ticks
}

const time = (iso) => Date.parse(`${iso}T00:00:00Z`)
const H = 240, L = 72, R = 16, T = 12, B = 28

export function BalanceLine({ data }) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState(null)
  useEffect(() => setActive(null), [data])

  const values = data.map((d) => d.balance)
  const ticks = data.length ? niceTicks(Math.min(0, ...values), Math.max(0, ...values)) : []
  const [t0, t1] = data.length ? [time(data[0].date), time(data.at(-1).date)] : [0, 0]
  const x = (d) => (t1 === t0 ? (L + width - R) / 2 : L + ((time(d.date) - t0) / (t1 - t0)) * (width - L - R))
  const y = (v) => H - B - ((v - ticks[0]) / (ticks.at(-1) - ticks[0])) * (H - T - B)
  // Em degraus: o saldo fica parado até o próximo lançamento.
  const path = data.map((d, i) => (i ? `H${x(d)}V${y(d.balance)}` : `M${x(d)},${y(d.balance)}`)).join('')
  const point = data[active]

  function onMove(e) {
    const px = e.clientX - ref.current.getBoundingClientRect().left
    let best = 0
    data.forEach((d, i) => { if (Math.abs(x(d) - px) < Math.abs(x(data[best]) - px)) best = i })
    setActive(best)
  }
  function onKey(e) {
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!delta) return
    e.preventDefault()
    setActive((a) => Math.min(data.length - 1, Math.max(0, (a ?? data.length - 1) + delta)))
  }

  return (
    <div className="line-chart" ref={ref}>
      {!data.length ? <p className="muted">Sem saldo do banco no período.</p> : (
        <svg width={width} height={H} tabIndex={0} role="img"
          aria-label={`Saldo de ${day(data[0].date)} a ${day(data.at(-1).date)}; saldo final ${money(values.at(-1))}`}
          onPointerMove={onMove} onPointerLeave={() => setActive(null)}
          onKeyDown={onKey} onFocus={() => setActive((a) => a ?? data.length - 1)} onBlur={() => setActive(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line className={v === 0 ? 'axis' : 'grid'} x1={L} x2={width - R} y1={y(v)} y2={y(v)} />
              <text x={L - 8} y={y(v) + 4} textAnchor="end">{(v / 100).toLocaleString('pt-BR')}</text>
            </g>
          ))}
          <text x={t1 === t0 ? x(data[0]) : L} y={H - 6} textAnchor={t1 === t0 ? 'middle' : 'start'}>{day(data[0].date)}</text>
          {t1 !== t0 && <text x={width - R} y={H - 6} textAnchor="end">{day(data.at(-1).date)}</text>}
          {point && <line className="axis" x1={x(point)} x2={x(point)} y1={T} y2={H - B} />}
          <path className="line" d={path} />
          <circle className="dot" cx={x(point ?? data.at(-1))} cy={y((point ?? data.at(-1)).balance)} r="5" />
        </svg>
      )}
      {point && (
        <div className="tooltip" role="status" style={{ left: Math.min(Math.max(x(point), 70), width - 70) }}>
          <strong>{money(point.balance)}</strong><span>{day(point.date)}</span>
        </div>
      )}
    </div>
  )
}

const SERIES = [['income', 'Receitas'], ['expense', 'Despesas']]
const shortSheet = (sheet) => `${monthName(sheet).slice(0, 3)}/${sheet.slice(2, 4)}`
const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })

/** Coluna com o topo arredondado e a base reta. */
function column(x, y, w, h) {
  const r = Math.min(4, h, w / 2)
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`
}

/** data: [{ sheet, income, expense }] da planilha mais antiga para a mais nova */
export function SheetColumns({ data }) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState(null)
  useEffect(() => setActive(null), [data])
  const ticks = niceTicks(0, Math.max(0, ...data.flatMap((d) => [d.income, d.expense])))
  const top = T + 14 // espaço para o valor no topo da coluna
  const y = (v) => H - B - (v / ticks.at(-1)) * (H - top - B)
  const band = (width - L - R) / Math.max(1, data.length)
  const w = Math.min(24, band * 0.35)
  const center = (i) => L + band * (i + 0.5)
  const point = data[active]

  function onKey(e) {
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!delta) return
    e.preventDefault()
    setActive((a) => Math.min(data.length - 1, Math.max(0, (a ?? data.length - 1) + delta)))
  }

  return (
    <>
      <div className="legend">
        {SERIES.map(([key, name]) => <span key={key}><i className={key} />{name}</span>)}
      </div>
      <div className="line-chart" ref={ref}>
        {!data.length ? <p className="muted">Sem lançamentos.</p> : (
          <svg width={width} height={H} tabIndex={0} role="img" aria-label="Receitas e despesas por planilha; valores na tabela abaixo"
            onPointerLeave={() => setActive(null)} onKeyDown={onKey}
            onFocus={() => setActive((a) => a ?? data.length - 1)} onBlur={() => setActive(null)}>
            {ticks.map((v) => (
              <g key={v}>
                <line className={v === 0 ? 'axis' : 'grid'} x1={L} x2={width - R} y1={y(v)} y2={y(v)} />
                <text x={L - 8} y={y(v) + 4} textAnchor="end">{(v / 100).toLocaleString('pt-BR')}</text>
              </g>
            ))}
            {data.map((d, i) => (
              <g key={d.sheet} className={active === i ? 'active' : undefined} onPointerEnter={() => setActive(i)}>
                <rect x={center(i) - band / 2} y={0} width={band} height={H} fill="transparent" />
                {SERIES.map(([key], s) => d[key] > 0 && (
                  <g key={key}>
                    <path className={key} d={column(center(i) + (s ? 1 : -w - 1), y(d[key]), w, H - B - y(d[key]))} />
                    {band >= 110 && (
                      <text x={center(i) + (s ? 4 : -4)} y={y(d[key]) - 5} textAnchor={s ? 'start' : 'end'}>{compact.format(d[key] / 100)}</text>
                    )}
                  </g>
                ))}
                {(band >= 44 || (data.length - 1 - i) % 2 === 0) && <text x={center(i)} y={H - 6} textAnchor="middle">{shortSheet(d.sheet)}</text>}
              </g>
            ))}
          </svg>
        )}
        {point && (
          <div className="tooltip" role="status" style={{ left: Math.min(Math.max(center(active), 100), width - 100) }}>
            <span>{monthName(point.sheet)}</span>
            {SERIES.map(([key, name]) => <div key={key}><i className={key} /><strong>{money(point[key])}</strong> <span>{name}</span></div>)}
          </div>
        )}
      </div>
      <details>
        <summary>Ver em tabela</summary>
        <div className="scroll">
          <table>
            <thead><tr><th>Planilha</th><th className="num">Receitas</th><th className="num">Despesas</th><th className="num">Resultado</th></tr></thead>
            <tbody>
              {data.toReversed().map((d) => (
                <tr key={d.sheet}>
                  <td>{monthName(d.sheet)}</td><td className="num">{money(d.income)}</td>
                  <td className="num">{money(d.expense)}</td><td className="num">{money(d.income - d.expense)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}

/**
 * Despesas empilhadas por mês, com a receita de cada mês como linha em degraus.
 * data: [{ sheet, income, expense, [key]: centavos }]; series: [[key, nome]] de baixo para cima
 */
export function ForecastColumns({ data, series }) {
  const [ref, width] = useWidth()
  const [active, setActive] = useState(null)
  useEffect(() => setActive(null), [data])
  const hasIncome = data.some((d) => d.income > 0)
  const ticks = niceTicks(0, Math.max(0, ...data.flatMap((d) => [d.income, d.expense])))
  const top = T + 14
  const y = (v) => H - B - (v / ticks.at(-1)) * (H - top - B)
  const band = (width - L - R) / data.length
  const w = Math.min(24, band * 0.6)
  const center = (i) => L + band * (i + 0.5)
  const point = data[active]

  function onKey(e) {
    const delta = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!delta) return
    e.preventDefault()
    setActive((a) => Math.min(data.length - 1, Math.max(0, (a ?? 0) + delta)))
  }

  return (
    <>
      <div className="legend">
        {series.map(([key, name]) => <span key={key}><i className={key} />{name}</span>)}
        {hasIncome && <span><i className="income-line" />Receitas</span>}
      </div>
      <div className="line-chart" ref={ref}>
        <svg width={width} height={H} tabIndex={0} role="img" aria-label="Despesas previstas por mês; valores na tabela abaixo"
          onPointerLeave={() => setActive(null)} onKeyDown={onKey}
          onFocus={() => setActive((a) => a ?? 0)} onBlur={() => setActive(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line className={v === 0 ? 'axis' : 'grid'} x1={L} x2={width - R} y1={y(v)} y2={y(v)} />
              <text x={L - 8} y={y(v) + 4} textAnchor="end">{(v / 100).toLocaleString('pt-BR')}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const parts = series.filter(([key]) => d[key] > 0)
            let below = 0
            return (
              <g key={d.sheet} className={active === i ? 'active' : undefined} onPointerEnter={() => setActive(i)}>
                <rect x={center(i) - band / 2} y={0} width={band} height={H} fill="transparent" />
                {parts.map(([key], n) => {
                  const bottom = y(below) - (n ? 2 : 0) // 2px de respiro entre as partes
                  below += d[key]
                  const h = Math.max(1, bottom - y(below))
                  const x = center(i) - w / 2
                  return <path key={key} className={key} d={n === parts.length - 1 ? column(x, bottom - h, w, h) : `M${x},${bottom}v${-h}h${w}v${h}Z`} />
                })}
                {band >= 60 && d.expense > 0 && <text x={center(i)} y={y(d.expense) - 5} textAnchor="middle">{compact.format(d.expense / 100)}</text>}
                {(band >= 44 || i % 2 === 0) && <text x={center(i)} y={H - 6} textAnchor="middle">{shortSheet(d.sheet)}</text>}
              </g>
            )
          })}
          {hasIncome && <path className="income-line" d={`M${L},${y(data[0].income)}` + data.map((d, i) => `V${y(d.income)}H${L + band * (i + 1)}`).join('')} />}
        </svg>
        {point && (
          <div className="tooltip" role="status" style={{ left: Math.min(Math.max(center(active), 130), width - 130) }}>
            <span>{monthName(point.sheet)}</span>
            {series.map(([key, name]) => <div key={key}><i className={key} /><strong>{money(point[key])}</strong> <span>{name}</span></div>)}
            <div><strong>{money(point.expense)}</strong> <span>Total de despesas</span></div>
            <div><strong>{money(point.income)}</strong> <span>Receitas</span></div>
          </div>
        )}
      </div>
    </>
  )
}
