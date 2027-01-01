// Lançamentos fixos copiados para a planilha seguinte e a troca deles pelos reais na importação.
import { addMonths, baseDescription, installmentOf, normalize } from './format.js'

/** Identifica o mesmo lançamento em planilhas diferentes: conta, sinal e descrição */
export const keyOf = (r) => `${r.account_id}|${Math.sign(r.amount)}|${normalize(r.description)}`

/**
 * Cópias, um mês depois, dos fixos que ainda não estão em `existing` (os lançamentos da planilha de destino).
 * Parcelas avançam um número; depois da última não há cópia.
 */
export function nextFixed(fixed, existing) {
  const count = Map.groupBy(existing, keyOf)
  const copies = fixed.flatMap((r) => {
    const part = installmentOf(r.description)
    if (part && part.number >= part.total) return []
    return [{
      ...r, date: addMonths(r.date, 1),
      description: part ? `${baseDescription(r.description)} (parcela ${part.number + 1} de ${part.total})` : r.description,
    }]
  })
  const missing = copies.filter((r) => !count.get(keyOf(r))?.pop())
  return { missing, present: copies.length - missing.length }
}

/** Pares [gerado, real] com a mesma conta, sinal e descrição; os de valor mais próximo primeiro, cada um usado uma vez. */
export function matchGenerated(generated, real) {
  const candidates = Map.groupBy(real, keyOf)
  const pairs = generated.flatMap((g) => (candidates.get(keyOf(g)) ?? []).map((r) => [g, r]))
    .sort(([g1, r1], [g2, r2]) => Math.abs(g1.amount - r1.amount) - Math.abs(g2.amount - r2.amount))
  const used = new Set()
  return pairs.filter(([g, r]) => !used.has(g) && !used.has(r) && used.add(g) && used.add(r))
}
