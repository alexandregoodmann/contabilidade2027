export async function api(method, path, body) {
  const isFile = body instanceof Blob
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': isFile ? 'application/octet-stream' : 'application/json' } : undefined,
    body: body && !isFile ? JSON.stringify(body) : body,
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { /* resposta não JSON */ }
  if (!res.ok) throw new Error(data?.error ?? `Erro ${res.status}`)
  return data
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const money = (cents) => brl.format(cents / 100)
/** "1.234,56" ou "1234,56" -> centavos */
export function parseAmount(text) {
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(text.trim())
  if (!m) throw new Error('Valor inválido. Use o formato 1.234,56.')
  return Number(m[1].replaceAll('.', '')) * 100 + Number((m[2] ?? '').padEnd(2, '0'))
}
export const amountText = (cents) => (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
export const day = (iso) => iso.split('-').reverse().join('/')
export const nextSheet = (sheet) => {
  const [y, m] = sheet.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
}
export function monthName(month) {
  const s = new Date(`${month}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return s[0].toUpperCase() + s.slice(1)
}
