// Extrato da Caixa em PDF. As páginas são imagens, então o texto vem de OCR, que erra
// dígitos. Cada página é lida mais de uma vez e um valor só é aceito se fechar com a
// sequência de saldos, do SALDO ANTERIOR até o lançamento mais recente.
import { ImportError, isValidTime, normalize, parseDate } from './format.js'
import { ocrPages } from './ocr.js'

// Limites das colunas, em pontos do PDF
const X = { doc: 125, history: 160, payee: 313, taxId: 385, amount: 440, balance: 488, end: 560 }
const NUMBERS = { range: [X.amount - 4, X.end], whitelist: '0123456789.,DC' }
const PASSES = [{ scale: 3.2875, range: [0, 596] }, { scale: 5, ...NUMBERS }]
const EXTRA_PASSES = [{ scale: 4, ...NUMBERS }, { scale: 6, ...NUMBERS }]

function toLines(words) {
  const lines = []
  for (const w of words.toSorted((a, b) => a.y - b.y)) {
    const line = lines.at(-1)
    if (line && Math.abs(line.y - w.y) < 4) line.words.push(w)
    else lines.push({ y: w.y, words: [w] })
  }
  return lines
}

const between = (line, from, to) => (line?.words ?? []).filter((w) => w.x >= from && w.x < to)
  .sort((a, b) => a.x - b.x).map((w) => w.text).join(' ')

/** Interpretações possíveis de um valor lido, em centavos: "13,738D" -> [-1373, -13738] */
export function moneyCandidates(text, defaultSign = 0) {
  const t = text.replace(/R\$|\s/g, '')
  const sign = /D\W*$/.test(t) ? -1 : /C\W*$/.test(t) ? 1 : defaultSign
  if (!sign) return []
  const digits = t.replace(/\D/g, '')
  const comma = /^(\D*\d[\d.]*),(\d{2})/.exec(t)
  const values = []
  if (comma) values.push(Number(comma[1].replace(/\D/g, '') + comma[2]))
  if (digits.length >= 3) values.push(Number(digits))
  return [...new Set(values.map((v) => v * sign))]
}

/**
 * Escolhe, entre as leituras, a combinação que fecha a sequência de saldos.
 * rows em ordem cronológica: { amounts: [], balances: [] }. Devolve [{ amount, balance }].
 */
export function reconcile(openings, rows) {
  // saldo -> { cost, ways, steps }; cost = saldos lidos errado, ways = soluções empatadas
  let states = new Map([...new Set(openings)].map((b) => [b, { cost: 0, ways: 1, steps: null }]))
  for (const row of rows) {
    const next = new Map()
    for (const [previous, state] of states) {
      for (const amount of new Set(row.amounts)) {
        const balance = previous + amount
        const cost = state.cost + (row.balances.includes(balance) ? 0 : 1)
        const found = next.get(balance)
        if (!found || cost < found.cost) {
          next.set(balance, { cost, ways: state.ways, steps: { amount, balance, previous: state.steps } })
        } else if (cost === found.cost) {
          found.ways += state.ways
        }
      }
    }
    // Mantém só os melhores para o número de estados não explodir
    states = new Map([...next].sort((a, b) => a[1].cost - b[1].cost).slice(0, 200))
  }
  // O último saldo precisa ter sido lido: é ele que confirma toda a sequência.
  const finals = [...states].filter(([balance]) => rows.at(-1).balances.includes(balance)).map(([, s]) => s)
  const best = Math.min(...finals.map((s) => s.cost))
  const winners = finals.filter((s) => s.cost === best)
  // Muitos saldos divergentes indicam linha faltando, não erro de leitura.
  if (winners.length !== 1 || winners[0].ways !== 1 || best > rows.length * 0.2) return null
  const result = []
  for (let s = winners[0].steps; s; s = s.previous) result.unshift({ amount: s.amount, balance: s.balance })
  return result
}

const cleanName = (s) => s.split(' ').map((w) => (/^[|Il]{2,}$/.test(w) ? 'I'.repeat(w.length) : w)).join(' ')

/** pages: para cada página, uma lista de palavras por passada (ver ocrPages) */
export function parsePages(pages) {
  const openings = []
  const rows = []
  let isStatement = false
  for (const passes of pages) {
    const [lines, ...numbers] = passes.map(toLines)
    for (const line of lines) {
      const read = (from, to, sign) => [line, ...numbers.map((n) => n.find((l) => Math.abs(l.y - line.y) < 4))]
        .flatMap((l) => moneyCandidates(between(l, from, to), sign))
      const text = normalize(between(line, 0, X.amount))
      if (text.includes('EXTRATO POR PERIODO')) isStatement = true
      if (text.includes('SALDO ANTERIOR')) openings.push(...read(X.balance, X.end, 1))

      const amounts = read(X.amount, X.balance, 0)
      const balances = read(X.balance, X.end, 1)
      const when = /^(\S+)\s*-\s*(\S+)$/.exec(between(line, 0, X.doc))
      if (!when) {
        if (amounts.length && balances.length) throw new ImportError(`Não consegui ler a data da linha "${text}".`)
        continue
      }
      const history = between(line, X.history, X.payee)
      if (!/\d{2}\/\d{2}\/\d{4}/.test(when[1]) && !amounts.length) continue
      if (normalize(history) === 'SALDO DIA') continue
      if (!isValidTime(when[2])) throw new ImportError(`Não consegui ler a hora da linha "${text}".`)
      if (!history) throw new ImportError(`Não consegui ler a descrição da linha "${text}".`)
      const payee = cleanName(between(line, X.payee, X.taxId))
      rows.push({
        date: parseDate(when[1]), time: when[2],
        description: payee ? `${history} - ${payee}` : history, amounts, balances,
      })
    }
  }
  if (!isStatement) throw new ImportError('PDF não reconhecido. Use o "Extrato por período" da Caixa ou a fatura do Mercado Pago.')
  if (!rows.length) throw new ImportError('O arquivo não contém lançamentos.')
  rows.reverse() // o extrato vem do mais novo para o mais antigo
  if (rows.some((r, i) => i > 0 && r.date < rows[i - 1].date)) {
    throw new ImportError('As datas do extrato foram lidas fora de ordem. Importe o CSV deste período.')
  }
  const values = reconcile(openings, rows)
  return values && rows.map(({ date, time, description }, i) => ({ date, time, description, ...values[i] }))
}

export async function parseCaixaPdf(pages) {
  const read = await ocrPages(pages, PASSES)
  let rows = parsePages(read)
  if (!rows) {
    const extra = await ocrPages(pages, EXTRA_PASSES)
    rows = parsePages(read.map((passes, i) => [...passes, ...extra[i]]))
  }
  if (!rows) {
    throw new ImportError('Não consegui ler os valores deste PDF com segurança: eles não fecham com os saldos. Nada foi importado; use o CSV deste período.')
  }
  return rows
}
