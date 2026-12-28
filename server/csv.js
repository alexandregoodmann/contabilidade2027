// Extrato da Caixa em CSV: Data;Hora;Descricao;Valor;Saldo
import { ImportError, isValidTime, normalize, parseDate, parseMoney } from './format.js'

const COLUMNS = ['DATA', 'HORA', 'DESCRICAO', 'VALOR', 'SALDO']

// Quantas vezes saldo anterior + valor != saldo da linha
const countBreaks = (rows) =>
  rows.filter((r, i) => i > 0 && rows[i - 1].balance + r.amount !== r.balance).length

/** Devolve as linhas em ordem cronológica e o número de quebras na sequência de saldos. */
export function parseCsv(content) {
  const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/)
  const header = lines[0].split(';').map(normalize)
  const index = COLUMNS.map((c) => header.indexOf(c))
  if (index.includes(-1)) {
    throw new ImportError('Cabeçalho inválido. Esperado: Data;Hora;Descricao;Valor;Saldo')
  }
  const rows = []
  lines.forEach((line, i) => {
    if (i === 0 || !line.trim()) return
    try {
      const cells = line.split(';')
      if (cells.length !== header.length) throw new ImportError('número de colunas inesperado')
      const [date, time, description, amount, balance] = index.map((c) => cells[c].trim())
      if (!isValidTime(time)) throw new ImportError(`hora inválida: "${time}"`)
      if (!description) throw new ImportError('descrição vazia')
      rows.push({
        date: parseDate(date), time, description,
        amount: parseMoney(amount), balance: parseMoney(balance),
      })
    } catch (e) {
      if (e instanceof ImportError) throw new ImportError(`Linha ${i + 1}: ${e.message}`)
      throw e
    }
  })
  if (!rows.length) throw new ImportError('O arquivo não contém lançamentos.')

  // O banco exporta do mais novo para o mais antigo; o saldo indica a ordem real
  // mesmo quando há lançamentos no mesmo segundo.
  const reversed = rows.toReversed()
  const [asIs, rev] = [countBreaks(rows), countBreaks(reversed)]
  const key = (r) => r.date + r.time
  const newestFirst = asIs === rev ? key(rows[0]) > key(rows.at(-1)) : rev < asIs
  return { rows: newestFirst ? reversed : rows, balanceBreaks: Math.min(asIs, rev) }
}
