/** Problema no arquivo do usuário; a mensagem é mostrada na tela. */
export class ImportError extends Error {}

export const normalize = (s) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim()

const INSTALLMENT = / \(parcela (\d+) de (\d+)\)$/i
/** Descrição sem o número da parcela, para que a mesma compra siga a mesma regra. */
export const baseDescription = (s) => s.replace(INSTALLMENT, '')
/** "Loja (parcela 2 de 6)" -> { number: 2, total: 6 }; null se não for parcela */
export function installmentOf(s) {
  const m = INSTALLMENT.exec(s)
  return m && { number: Number(m[1]), total: Number(m[2]) }
}

/** "-R$ 1.234,56" -> -123456 (centavos, inteiro) */
export function parseMoney(text) {
  const m = /^(-?)\s*(?:R\$)?\s*(-?)(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})$/.exec(text.trim())
  if (!m) throw new ImportError(`valor inválido: "${text}"`)
  const cents = Number(m[3].replaceAll('.', '')) * 100 + Number(m[4])
  return (m[1] || m[2]) && cents ? -cents : cents
}

export function isValidDate(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso
}

/** Soma meses mantendo o dia, limitado ao último dia do mês. */
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number)
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10)
}

export function parseDate(text) {
  const m = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec(text.trim())
  const iso = m && `${m[3].length === 2 ? '20' : ''}${m[3]}-${m[2]}-${m[1]}`
  if (!iso || !isValidDate(iso)) throw new ImportError(`data inválida: "${text}"`)
  return iso
}

export const isValidTime = (s) => /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(s)
