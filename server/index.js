import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { createApp } from './app.js'
import { openDb } from './db.js'

const path = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url))
const port = Number(process.env.PORT ?? 3027)

const app = createApp(openDb(process.env.DB_PATH ?? path('data/contabilidade.db')))
const server = createServer(app)

if (process.argv.includes('--dev')) {
  const { createServer: createVite } = await import('vite')
  const vite = await createVite({ root: path('.'), server: { middlewareMode: true, hmr: { server } } })
  app.use(vite.middlewares)
} else {
  app.use(express.static(path('dist')))
}

server.listen(port, '127.0.0.1', () => console.log(`Contabilidade em http://localhost:${port}`))
