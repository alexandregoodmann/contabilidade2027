// Identifica o arquivo e devolve { type, rows, warnings } com as linhas em ordem cronológica.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { parseCaixaPdf } from './caixa-pdf.js'
import { parseCsv } from './csv.js'
import { ImportError } from './format.js'
import { parseMercadoPago } from './mercadopago-pdf.js'

const MAX_PAGES = 40

function decodeText(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}

async function textLines(page) {
  const { items } = await page.getTextContent()
  const lines = []
  for (const item of items.filter((i) => i.str?.trim())) {
    const [x, y] = item.transform.slice(4)
    const line = lines.find((l) => Math.abs(l.y - y) < 2)
    const cell = { x, text: item.str.trim() }
    if (line) line.cells.push(cell)
    else lines.push({ y, cells: [cell] })
  }
  return lines.sort((a, b) => b.y - a.y)
    .map((l) => l.cells.sort((a, b) => a.x - b.x).map((c) => c.text))
}

async function readPdf(buffer) {
  const task = getDocument({ data: new Uint8Array(buffer), verbosity: 0 })
  try {
    const doc = await task.promise.catch((e) => {
      throw new ImportError(e.name === 'PasswordException'
        ? 'O PDF está protegido por senha.' : 'Não foi possível abrir o PDF.')
    })
    if (doc.numPages > MAX_PAGES) throw new ImportError(`O PDF tem mais de ${MAX_PAGES} páginas.`)
    const pages = []
    for (let i = 1; i <= doc.numPages; i++) pages.push(await doc.getPage(i))
    const text = await Promise.all(pages.map(textLines))
    const flat = text.flat(2)
    if (!flat.length) return { type: 'bank', rows: await parseCaixaPdf(pages), warnings: [] }
    if (flat.some((t) => /Mercado Pago/i.test(t)) && flat.includes('Detalhes de consumo')) {
      const { rows, matches } = parseMercadoPago(text)
      return {
        type: 'card', rows,
        warnings: matches ? [] : ['a soma dos lançamentos não bate com o total da fatura; confira se há encargos ou créditos que não foram lidos.'],
      }
    }
    throw new ImportError('PDF não reconhecido. Use o "Extrato por período" da Caixa ou a fatura do Mercado Pago.')
  } finally {
    await task.destroy()
  }
}

export async function readStatement(buffer) {
  if (buffer.subarray(0, 1024).includes('%PDF-')) return readPdf(buffer)
  const { rows, balanceBreaks } = parseCsv(decodeText(buffer))
  return {
    type: 'bank', rows,
    warnings: balanceBreaks ? [`o saldo não fecha em ${balanceBreaks} ponto(s) do arquivo; pode faltar algum lançamento.`] : [],
  }
}

/**
 * Identifica o lançamento dentro da conta, para reimportar sem duplicar. No banco, a
 * descrição e a hora ficam de fora porque podem variar entre o CSV e o OCR do PDF.
 */
export function withKeys(rows) {
  const seen = new Map()
  return rows.map((r) => {
    const base = r.balance === null
      ? `${r.date}|${r.amount}|${r.description}` : `${r.date}|${r.amount}|${r.balance}`
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return { ...r, key: `${base}|${n}` }
  })
}
