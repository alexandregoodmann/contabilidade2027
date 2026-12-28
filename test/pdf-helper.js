// Gera PDFs fictícios mínimos para os testes.
import { createCanvas } from '@napi-rs/canvas'

function build(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']
  const add = (o) => objects.push(o)
  const stream = (dict, data) => Buffer.concat([
    Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, Buffer.from('\nendstream')])
  const kids = pages.map(({ content, image }) => {
    const img = image && add(stream(`/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, image.data))
    const body = add(stream('', Buffer.from(content, 'latin1')))
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${body} 0 R /Resources << /Font << /F1 3 0 R >> ${img ? `/XObject << /Im ${img} 0 R >>` : ''} >> >>`)
  })
  objects[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] >>`
  const parts = [Buffer.from('%PDF-1.4\n')]
  const offsets = []
  let size = parts[0].length
  const push = (b) => { parts.push(b); size += b.length }
  objects.forEach((o, i) => {
    offsets.push(size)
    push(Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(o), Buffer.from('\nendobj\n')]))
  })
  const xref = size
  push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`))
  return Buffer.concat(parts)
}

/** pages: [[ [x, texto], ... ], ...] — uma lista de linhas por página */
export const textPdf = (pages) => build(pages.map((lines) => ({
  content: lines.flatMap((line, i) => line.map(([x, text]) =>
    `BT /F1 9 Tf ${x} ${800 - i * 20} Td (${text.replace(/[\\()]/g, '\\$&')}) Tj ET`)).join('\n'),
})))

/** Mesmas linhas, mas desenhadas como imagem, igual ao extrato da Caixa. */
export const imagePdf = (pages) => build(pages.map((lines) => {
  const scale = 3.2875
  const canvas = createCanvas(Math.round(595 * scale), Math.round(842 * scale))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#222'
  ctx.font = `${6.4 * scale}px Roboto, Arial, "DejaVu Sans", sans-serif`
  lines.forEach((line, i) => line.forEach(([x, text]) => ctx.fillText(text, x * scale, (60 + i * 23) * scale)))
  return {
    content: 'q 595 0 0 842 0 0 cm /Im Do Q',
    image: { width: canvas.width, height: canvas.height, data: canvas.toBuffer('image/jpeg', 95) },
  }
}))

const entry = (when, doc, history, payee, amount, balance) =>
  [[41, when], [128, doc], [164, history], [319, payee], [448, amount], [494, balance]]

/** Mesmo período de fixtures/extrato.csv, mais um lançamento. */
export const caixaLines = [
  [[41, 'Extrato por período']],
  [[41, 'Cliente'], [170, 'FULANO DE TAL']],
  [[319, 'SALDO ANTERIOR'], [494, 'R$ 1.000,00 C']],
  entry('03/02/2027 - 09:15:00', '030915', 'PIX ENVIADO', 'Beltrano Exemplo', '80,00 D', '3.800,00 C'),
  entry('02/02/2027 - 00:00:00', '000000', 'SALDO DIA', '', '0,00 C', '3.880,00 C'),
  entry('02/02/2027 - 10:00:00', '021000', 'COMPRA CARTAO DEBITO', 'Padaria Exemplo', '20,00 D', '3.880,00 C'),
  entry('31/01/2027 - 18:00:00', '311800', 'COMPRA CARTAO DEBITO', 'Loja Exemplo', '100,00 D', '3.900,00 C'),
  entry('10/01/2027 - 12:00:00', '101200', 'COMPRA CARTAO DEBITO', 'Loja Exemplo', '50,50 D', '4.000,00 C'),
  entry('10/01/2027 - 12:00:00', '101200', 'PAGAMENTO PIX', 'Fulano Imoveis', '1.949,50 D', '4.050,50 C'),
  entry('05/01/2027 - 08:00:00', '000237', 'RECEBIMENTO TED SALARIO', 'Fulano', '5.000,00 C', '6.000,00 C'),
]

export const invoicePages = ({ total = 'R$ 180,00', cardTotal = 'R$ 180,00' } = {}) => [
  [
    [[42, 'Fatura Mercado Pago']],
    [[42, 'Total da fatura de dezembro'], [219, 'R$ 300,00']],
    [[335, 'Total'], [478, total]],
  ],
  [
    [[42, 'Vencimento: 16/01/2027']],
    [[42, 'Detalhes de consumo']],
    [[42, 'Movimentações na fatura']],
    [[42, 'Data'], [94, 'Movimentações'], [498, 'Valor em R$']],
    [[42, '14/12'], [94, 'Pagamento da fatura de dezembro/2026'], [499, 'R$ 300,00']],
    [[42, 'Cartão Visa [************0000]']],
    [[42, '31/10'], [94, 'LOJA PARCELADA'], [395, 'Parcela 2 de 3'], [508, 'R$ 100,00']],
    [[42, '20/12'], [94, 'LIVRARIA EXEMPLO'], [508, 'R$ 40,00']],
    [[42, '20/12'], [94, 'LIVRARIA EXEMPLO'], [508, 'R$ 40,00']],
    [[42, 'Total'], [505, cardTotal]],
  ],
]
