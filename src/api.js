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
export const day = (iso) => iso.split('-').reverse().join('/')
export function monthName(month) {
  const s = new Date(`${month}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return s[0].toUpperCase() + s.slice(1)
}
