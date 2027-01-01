// Previsão das planilhas seguintes a partir do que já foi lançado, nelas e nas anteriores.
import { keyOf } from './fixed.js'
import { baseDescription, installmentOf } from './format.js'

const MONTHS = 12
const WINDOW = 3 // planilhas olhadas para trás, contando a base

const toIndex = (sheet) => Number(sheet.slice(0, 4)) * 12 + Number(sheet.slice(5)) - 1
const toSheet = (n) => `${String(Math.floor(n / 12)).padStart(4, '0')}-${String((n % 12) + 1).padStart(2, '0')}`

const income = (rows) => rows.reduce((s, r) => s + Math.max(r.amount, 0), 0)
const expense = (rows) => rows.reduce((s, r) => s + Math.max(-r.amount, 0), 0)
const sum = (rows) => rows.reduce((s, r) => s + r.amount, 0)

/** Planilha mais recente das linhas. As importadas têm preferência: um lançamento manual avulso não representa o mês. */
function latestSheet(rows) {
  const imported = rows.filter((r) => !r.manual)
  return (imported.length ? imported : rows).reduce((max, r) => (r.sheet > max ? r.sheet : max), '')
}

/** rows sem as que já aparecem em present, descontadas uma a uma */
function without(rows, present) {
  const count = Map.groupBy(present, keyOf)
  return rows.filter((r) => !count.get(keyOf(r))?.pop())
}

/** Situação de uma conta na planilha base: o que se repete, as parcelas em aberto e a média do cartão. */
function startingPoint(rows, start) {
  const latest = latestSheet(rows)
  const open = rows.filter((r) => r.sheet === latest && installmentOf(r.description)).map((r) => toPurchase(r))
    .filter((p) => p.last > start)
  const recent = rows.filter((r) => r.sheet >= toSheet(start - WINDOW + 1))
  const single = recent.filter((r) => !installmentOf(r.description))
  const fixedRows = single.filter((r) => r.fixed)
  const fixedSheet = latestSheet(fixedRows)
  let average = 0
  if (rows[0]?.type === 'card' && recent.length) {
    const invoices = recent.filter((r) => r.sheet <= latest)
    const purchases = single.filter((r) => r.sheet <= latest && !r.fixed)
    average = Math.round(expense(purchases) / new Set(invoices.map((r) => r.sheet)).size)
  }
  return { open, fixed: fixedRows.filter((r) => r.sheet === fixedSheet), average }
}

/** Compra parcelada a partir de uma das parcelas; last = índice da planilha da última */
function toPurchase(row) {
  const { number, total } = installmentOf(row.description)
  return { row, total, last: toIndex(row.sheet) + total - number }
}
/** A parcela que se espera na planilha de índice n */
const expectedAt = (p, n) => ({ ...p.row, description: `${baseDescription(p.row.description)} (parcela ${p.total - (p.last - n)} de ${p.total})` })

/**
 * rows: lançamentos que contam nos totais, com { account_id, type, sheet, description, amount, fixed, manual, generated }.
 * Em cada planilha depois da base vale o que já está lançado nela; o resto é previsto, conta por conta:
 * - Fixos: repetem os últimos conhecidos, menos os já lançados. Se a planilha foi gerada ou importada com fixos
 *   marcados, valem só os dela, e são eles que se repetem daí em diante.
 * - Parcelas: seguem até a última, mesmo que marcadas como fixas. Uma fatura importada vale por inteiro.
 * - Outras compras no cartão: média mensal (estimativa), exceto nas planilhas com fatura importada.
 */
export function buildForecast(rows, base = latestSheet(rows)) {
  if (!base) return { base: null, months: [], fixed: [], installments: [], cardAverage: 0 }
  const start = toIndex(base)
  const months = Array.from({ length: MONTHS }, (_, i) => {
    const sheet = toSheet(start + i + 1)
    return { sheet, exists: rows.some((r) => r.sheet === sheet), income: 0, card: 0, fixed: 0, installments: 0, other: 0 }
  })
  const fixed = []
  const installments = []
  let cardAverage = 0

  for (const all of Map.groupBy(rows, (r) => r.account_id).values()) {
    const point = startingPoint(all.filter((r) => r.sheet <= base), start)
    const { average } = point
    let { open, fixed: repeated } = point
    let purchases = [...open]
    cardAverage += average

    months.forEach((month, i) => {
      const n = start + i + 1
      const actual = all.filter((r) => r.sheet === month.sheet)
      const invoice = all[0].type === 'card' && actual.some((r) => !r.manual)
      const parts = actual.filter((r) => installmentOf(r.description))
      const single = actual.filter((r) => !installmentOf(r.description))

      const marked = single.filter((r) => r.fixed)
      const whole = marked.some((r) => r.generated || !r.manual)
      const fixedNow = whole ? marked : [...marked, ...without(repeated, single)]
      repeated = whole ? marked : [...without(repeated, marked), ...marked]

      // Cada parcela lançada toma o lugar da esperada, ou começa uma compra nova
      const waiting = open.filter((p) => p.last >= n)
      for (const r of parts) {
        const at = waiting.findIndex((p) => keyOf(expectedAt(p, n)) === keyOf(r))
        if (at >= 0) waiting.splice(at, 1)[0].row = r
        else {
          const purchase = toPurchase(r)
          open.push(purchase)
          purchases.push(purchase)
        }
      }
      if (invoice) { // não veio na fatura: foi antecipada ou cancelada
        open = open.filter((p) => !waiting.includes(p))
        purchases = purchases.filter((p) => !waiting.includes(p))
      }
      const expected = invoice ? [] : waiting.map((p) => p.row)

      const others = single.filter((r) => !r.fixed)
      month.income += income(fixedNow) + income(others)
      month.fixed += expense(fixedNow)
      month.installments += 0 - sum(parts) - sum(expected)
      month.other += expense(others)
      if (!invoice) month.card += average
    })

    fixed.push(...repeated.map((r) => ({ description: r.description, amount: r.amount, from: r.sheet })))
    installments.push(...purchases.map((p) => ({
      description: baseDescription(p.row.description), amount: p.row.amount,
      remaining: Math.min(p.last - start, p.total), last: toSheet(p.last),
    })))
  }
  fixed.sort((a, b) => a.amount - b.amount)
  installments.sort((a, b) => b.last.localeCompare(a.last) || a.amount - b.amount)
  return { base, months, fixed, installments, cardAverage }
}
