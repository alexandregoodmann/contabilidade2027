// Fatura do cartão Mercado Pago em PDF (tem texto, não precisa de OCR).
import { ImportError, isValidDate, normalize, parseDate, parseMoney } from './format.js'

const MONEY = /^-?\s*R\$\s*-?[\d.]+,\d{2}$/
const CREDIT = /^(PAGAMENTO|ESTORNO|CREDITO|DEVOLUCAO|REEMBOLSO|CANCELAMENTO)/

/** Soma meses mantendo o dia, limitado ao último dia do mês. */
function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}

/**
 * A fatura traz só dia/mês, e toda parcela repete a data da compra. A parcela k
 * é lançada k-1 meses depois, no ano mais recente que não passe do vencimento.
 */
function resolveDate(dayMonth, installment, due) {
  const [d, m] = dayMonth.split('/')
  for (let year = Number(due.slice(0, 4)); year > due.slice(0, 4) - 5; year--) {
    const bought = `${year}-${m}-${d}`
    if (!isValidDate(bought)) continue
    const date = addMonths(bought, installment - 1)
    if (date <= due) return date
  }
  throw new ImportError(`data inválida: "${dayMonth}"`)
}

/** pages: para cada página, as linhas; cada linha é a lista dos seus textos, da esquerda para a direita */
export function parseMercadoPago(pages) {
  const lines = pages.flat()
  const cells = lines.flat()
  const after = (test) => {
    const i = cells.findIndex(test)
    return i >= 0 && MONEY.test(cells[i + 1] ?? '') ? parseMoney(cells[i + 1]) : null
  }
  const due = cells.map((c) => /^Vencimento: (\d{2}\/\d{2}\/\d{4})$/.exec(c)).find(Boolean)
  if (!due) throw new ImportError('Não encontrei o vencimento da fatura.')
  const dueDate = parseDate(due[1])

  const rows = []
  let section = null // { name, card, sum }
  for (const line of lines) {
    const title = line.join(' ')
    if (/^Movimentações na fatura$/.test(title)) section = { name: title, card: false, sum: 0 }
    else if (/^Cartão .*\[\*+\d{4}\]$/.test(title)) section = { name: title, card: true, sum: 0 }
    else if (section?.card && line[0] === 'Total') {
      if (line.length !== 2 || parseMoney(line[1]) !== section.sum) {
        throw new ImportError(`A soma dos lançamentos não bate com o total de "${section.name}". Nada foi importado.`)
      }
      section = null
    } else if (section && /^\d{2}\/\d{2}$/.test(line[0])) {
      if (line.length < 3 || !MONEY.test(line.at(-1))) throw new ImportError(`Linha não reconhecida: "${title}".`)
      const text = line.slice(1, -1).join(' ')
      const part = /^(.*?)\s*Parcela (\d+) de (\d+)$/i.exec(text)
      const value = parseMoney(line.at(-1))
      section.sum += value
      // Valores são impressos sem sinal; nas movimentações, pagamentos e estornos são créditos.
      const credit = !section.card && CREDIT.test(normalize(text))
      rows.push({
        date: resolveDate(line[0], part ? Number(part[2]) : 1, dueDate), time: '00:00:00',
        description: part ? `${part[1]} (parcela ${part[2]} de ${part[3]})` : text,
        amount: credit ? value : -value, balance: null,
      })
    }
  }
  if (section?.card) throw new ImportError(`Não encontrei o total de "${section.name}". Nada foi importado.`)
  if (!rows.length) throw new ImportError('O arquivo não contém lançamentos.')

  // total = fatura anterior - créditos + compras e encargos
  const total = after((c) => c === 'Total')
  const previous = after((c) => /^Total da fatura de /.test(c))
  const sum = rows.reduce((s, r) => s + r.amount, 0)
  const matches = total !== null && previous !== null && previous - sum === total
  return { rows: rows.sort((a, b) => a.date.localeCompare(b.date)), matches }
}
