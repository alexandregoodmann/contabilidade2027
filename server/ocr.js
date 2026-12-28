import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { createCanvas } from '@napi-rs/canvas'
import { createWorker } from 'tesseract.js'

// Modelo do idioma vem do node_modules: nada é baixado nem enviado para fora.
const langPath = join(
  dirname(createRequire(import.meta.url).resolve('@tesseract.js-data/por/package.json')), '4.0.0_best_int')
const MAX_WORKERS = 3

async function render(page, scale, [x0, x1]) {
  const viewport = page.getViewport({ scale, offsetX: -x0 * scale })
  const canvas = createCanvas(Math.ceil((x1 - x0) * scale), Math.ceil(viewport.height))
  await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
  return canvas.toBuffer('image/png')
}

/** Palavras com posição em pontos do PDF: { text, x, y } (y = centro, de cima para baixo). */
async function readWords(worker, page, { scale, range, whitelist = '' }) {
  await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: whitelist })
  const { data } = await worker.recognize(await render(page, scale, range), {}, { text: false, tsv: true })
  return data.tsv.split('\n').map((l) => l.split('\t')).filter((c) => c[0] === '5' && c[11]?.trim())
    .map((c) => ({ text: c[11].trim(), x: range[0] + c[6] / scale, y: (Number(c[7]) + c[9] / 2) / scale }))
}

/** Lê todas as páginas; para cada uma devolve uma lista de palavras por passada. */
export async function ocrPages(pages, passes) {
  const results = []
  let next = 0
  const run = async () => {
    const worker = await createWorker('por', 1, { langPath, cacheMethod: 'none' })
    try {
      while (next < pages.length) {
        const i = next++
        results[i] = []
        for (const pass of passes) results[i].push(await readWords(worker, pages[i], pass))
      }
    } finally {
      await worker.terminate()
    }
  }
  await Promise.all(Array.from({ length: Math.min(MAX_WORKERS, pages.length) }, run))
  return results
}
