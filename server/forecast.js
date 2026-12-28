// Previsão das planilhas seguintes a partir do que já foi lançado.
import { baseDescription, installmentOf } from './format.js'

const MONTHS = 12
const WINDOW = 3 // planilhas olhadas para trás, contando a base

const toIndex = (sheet) => Number(sheet.slice(0, 4)) * 12 + Number(sheet.slice(5)) - 1
const toSheet = (n) => `${String(Math.floor(n / 12)).padStart(4, '0')}-${String((n % 12) + 1).padStart(2, '0')}`

const sum = (rows) => rows.reduce((s, r) => s + r.amount, 0)

/** Planilha mais recente das linhas. As importadas têm preferência: um lançamento manual avulso não representa o mês. */
function latestSheet(rows) {
  const imported = rows.filter((r) => !r.manual)
  return (imported.length ? imported : rows).reduce((max, r) => (r.sheet > max ? r.sheet : max), '')
}

/**
 * rows: lançamentos que contam nos totais, com { account_id, type, sheet, description, amount, fixed, manual }.
 * - Fixos: de cada conta, os da planilha mais recente que tenha fixos se repetem todo mês.
 * - Parcelas: de cada conta, as da planilha mais recente seguem até a última, mesmo que marcadas como fixas.
 * - Outras compras no cartão: média mensal, por cartão, do que não é fixo nem parcela (estimativa).
 */
export function buildForecast(rows, base = latestSheet(rows)) {
  if (!base) return { base: null, months: [], fixed: [], installments: [], cardAverage: 0 }
  const start = toIndex(base)
  const windowStart = toSheet(start - WINDOW + 1)
  const accounts = Map.groupBy(rows.filter((r) => r.sheet <= base), (r) => r.account_id)

  const fixed = []
  const installments = []
  let cardAverage = 0
  for (const all of accounts.values()) {
    const latest = latestSheet(all)
    for (const r of all) {
      const part = r.sheet === latest && installmentOf(r.description)
      const last = part && toIndex(latest) + part.total - part.number
      if (part && last > start) {
        installments.push({
          description: baseDescription(r.description), amount: r.amount, from: r.sheet,
          remaining: last - start, last: toSheet(last),
        })
      }
    }

    const recent = all.filter((r) => r.sheet >= windowStart)
    const single = recent.filter((r) => !installmentOf(r.description))
    const fixedRows = single.filter((r) => r.fixed)
    const fixedSheet = latestSheet(fixedRows)
    fixed.push(...fixedRows.filter((r) => r.sheet === fixedSheet)
      .map((r) => ({ description: r.description, amount: r.amount, from: r.sheet })))

    if (all[0].type === 'card' && recent.length) {
      const invoices = recent.filter((r) => r.sheet <= latest)
      const purchases = single.filter((r) => r.sheet <= latest && !r.fixed && r.amount < 0)
      cardAverage += Math.round((0 - sum(purchases)) / new Set(invoices.map((r) => r.sheet)).size)
    }
  }
  fixed.sort((a, b) => a.amount - b.amount)
  installments.sort((a, b) => b.remaining - a.remaining || a.amount - b.amount)

  const income = sum(fixed.filter((r) => r.amount > 0))
  const fixedExpense = 0 - sum(fixed.filter((r) => r.amount < 0))
  const months = Array.from({ length: MONTHS }, (_, i) => ({
    sheet: toSheet(start + i + 1),
    income,
    fixed: fixedExpense,
    installments: 0 - sum(installments.filter((p) => p.remaining > i)),
    card: cardAverage,
  }))
  return { base, months, fixed, installments, cardAverage }
}
