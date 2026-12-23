import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { BotState, Snapshot } from '../shared/types.ts'
import { equityOf } from './broker.ts'
import { tick } from './engine.ts'
import { sources } from './sources/index.ts'
import { Telegram } from './telegram.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const dataDir = process.env.BROCKENT_DATA ?? join(root, 'data')
const files = { state: join(dataDir, 'state.json'), snapshot: join(dataDir, 'snapshot.json') }

/** Un archivo dañado detiene el bot: es mejor que empezar de cero y borrar el historial. */
const load = <T,>(f: string): T | null => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null)
function save(f: string, x: unknown) {
  mkdirSync(dataDir, { recursive: true })
  writeFileSync(`${f}.tmp`, JSON.stringify(x))
  renameSync(`${f}.tmp`, f)
}

let state = load<BotState>(files.state)
let snapshot = load<Snapshot>(files.snapshot)
const token = process.env.TELEGRAM_BOT_TOKEN
const telegram = token ? new Telegram(token, process.env.TELEGRAM_CHAT_ID) : null
const warn = (e: unknown) => console.error(new Date().toISOString(), e instanceof Error ? e.message : e)

async function run() {
  const wasPaused = state?.paused
  const r = await tick(state, snapshot, sources)
  // Si desde Telegram se pausó o reanudó durante la revisión, esa orden gana.
  if (state && state.paused !== wasPaused) r.state.paused = r.snapshot.paused = state.paused
  state = r.state
  snapshot = r.snapshot
  save(files.state, state)
  save(files.snapshot, snapshot)
  if (telegram) {
    await telegram.notify(state, r.trades).catch(warn)
    await telegram.dailySummary(state, snapshot, Date.now()).then(() => save(files.state, state)).catch(warn)
  }
  const p = state.portfolios[0]
  console.log(`${new Date().toISOString()} valor ${equityOf(p).toFixed(2)} MXN, ${p.positions.length} posiciones, ${r.trades.length} operaciones`)
  for (const e of snapshot.errors) console.log(`  aviso: ${e}`)
}

function persistPause() {
  if (!state || !snapshot) return
  snapshot.paused = state.paused
  save(files.state, state)
  save(files.snapshot, snapshot)
}

if (process.argv[2] === 'once') {
  // Primero los comandos pendientes, para que una pausa pedida valga desde esta revisión.
  if (telegram && state && snapshot) { await telegram.poll(() => ({ state: state!, snapshot: snapshot! })).catch(warn); persistPause() }
  await run()
} else {
  const everyMs = Math.max(1, Number(process.env.BROCKENT_MINUTES ?? 2)) * 60_000
  const port = Number(process.env.PORT ?? 4780)
  const types: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }
  // Solo escucha en esta computadora.
  createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '')
    if (path === '/api') {
      if (!state || !snapshot) { res.writeHead(503).end('{}'); return }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ state, snapshot }))
      return
    }
    const file = join(root, 'dist', path === '/' ? 'index.html' : path)
    try {
      const body = readFileSync(file)
      res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': path.startsWith('/assets/') ? 'max-age=31536000' : 'no-store' }).end(body)
    } catch { res.writeHead(404).end('No encontrado') }
  }).listen(port, '127.0.0.1', () => console.log(`Panel en http://localhost:${port}`))

  if (telegram) void (async () => {
    for (;;) {
      try {
        if (state && snapshot) { await telegram.poll(() => ({ state: state!, snapshot: snapshot! }), 25); persistPause() } else await new Promise((r) => setTimeout(r, 2000))
      } catch (e) { warn(e); await new Promise((r) => setTimeout(r, 10_000)) }
    }
  })()
  for (;;) {
    await run().catch(warn)
    await new Promise((r) => setTimeout(r, everyMs))
  }
}
