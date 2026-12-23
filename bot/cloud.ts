import type { BotState, OrderRequest, Snapshot } from '../shared/types.ts'
import { tick } from './engine.ts'
import { OrderError, parseOrder, placeOrder, type OrderDone } from './orders.ts'
import { sources as live } from './sources/index.ts'
import type { Sources } from './engine.ts'
import { tradeText, Telegram, type Actions } from './telegram.ts'

/** Lo mínimo que se usa de la librería `postgres`. */
type Sql = {
  (q: TemplateStringsArray, ...v: unknown[]): Promise<any[]>
  json(x: unknown): unknown
  begin<T>(fn: (tx: Sql) => Promise<T>): Promise<T>
}

/**
 * El bot en Supabase, en una sola dirección:
 *  GET               lo que muestra la página (cartera ficticia, sin datos personales)
 *  POST /tick        una revisión del mercado; la pide el reloj de la base de datos con su clave
 *  POST /telegram    un mensaje de Telegram, verificado con su clave
 *  POST /link        cambia el código que dio Telegram por un permiso para operar desde ese teléfono
 *  POST /order       una compra o venta manual; exige ese permiso
 *  POST /setup       registra la dirección en Telegram; se usa al instalar o al cambiar el token
 */
export function createHandler(sql: Sql, background: (p: Promise<unknown>) => void, selfUrl: string, sources: Sources = live) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': '*' }
  const json = (x: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json', ...cors, ...extra } })

  const doc = async <T,>(key: string): Promise<T | null> => (await sql`select value from bot_docs where key = ${key}`)[0]?.value ?? null
  const put = (db: Sql, key: string, value: unknown) =>
    db`insert into bot_docs (key, value, updated_at) values (${key}, ${db.json(value)}, now()) on conflict (key) do update set value = excluded.value, updated_at = now()`
  const secrets = async (): Promise<Record<string, string>> =>
    Object.fromEntries((await sql`select name, decrypted_secret from vault.decrypted_secrets where name like 'brockent_%'`).map((r) => [r.name.slice(9), r.decrypted_secret]))
  const telegramOf = (s: Record<string, string>) => (s.telegram_token ? new Telegram(s.telegram_token, s.telegram_chat) : null)

  const load = async () => {
    const [state, snapshot, paused] = await Promise.all([doc<BotState>('state'), doc<Snapshot>('snapshot'), doc<boolean>('paused')])
    if (state) state.paused = paused ?? false
    return { state, snapshot }
  }
  const sha = async (x: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)))].map((b) => b.toString(16).padStart(2, '0')).join('')

  /** Una orden manual y una revisión nunca escriben la cartera a la vez: la orden espera su turno. */
  async function order(o: OrderRequest): Promise<{ done: OrderDone; state: BotState; snapshot: Snapshot }> {
    const limit = Date.now() + 50_000
    while (!(await sql`update bot_lease set until = now() + interval '60 seconds' where id = 1 and until < now() returning id`).length) {
      if (Date.now() > limit) throw new OrderError('El bot está ocupado. Intenta en un minuto.')
      await new Promise((r) => setTimeout(r, 1000))
    }
    try {
      const { state, snapshot } = await load()
      if (!state || !snapshot) throw new OrderError('El bot todavía no arranca.')
      const done = await placeOrder(state, snapshot, o, sources)
      await put(sql, 'state', state)
      return { done, state, snapshot }
    } finally { await sql`update bot_lease set until = now() where id = 1` }
  }

  interface Pair { hash: string; until: number; tries: number }
  const actions: Actions = {
    order: async (o) => (await order(o)).done,
    code: async () => {
      const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
      await put(sql, 'pair', { hash: await sha(code), until: Date.now() + 600_000, tries: 0 } satisfies Pair)
      return code
    },
    unlink: async () => { await put(sql, 'devices', []) },
  }
  /** Cambia el código por un permiso. Cada código admite 5 intentos y se usa una vez. */
  async function link(code: string): Promise<string | null> {
    const hash = await sha(code)
    return sql.begin(async (tx) => {
      const pair: Pair | undefined = (await tx`select value from bot_docs where key = 'pair' for update`)[0]?.value
      if (!pair || pair.until < Date.now() || pair.tries >= 5) return null
      if (pair.hash !== hash) { await put(tx, 'pair', { ...pair, tries: pair.tries + 1 }); return null }
      const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('')
      const devices: { hash: string; at: number }[] = (await tx`select value from bot_docs where key = 'devices' for update`)[0]?.value ?? []
      await put(tx, 'devices', [...devices, { hash: await sha(token), at: Date.now() }].slice(-10))
      await put(tx, 'pair', { ...pair, until: 0 })
      return token
    })
  }
  const linked = async (req: Request) => {
    const token = req.headers.get('x-brockent-device')
    if (!token) return false
    const hash = await sha(token)
    return ((await doc<{ hash: string }[]>('devices')) ?? []).some((d) => d.hash === hash)
  }

  async function runTick(s: Record<string, string>) {
    // Un solo turno a la vez: si otra revisión sigue en marcha, esta se retira.
    const lease = await sql`update bot_lease set until = now() + interval '140 seconds' where id = 1 and until < now() returning id`
    if (!lease.length) return
    try {
      const [state, snapshot, paused] = await Promise.all([doc<BotState>('state'), doc<Snapshot>('snapshot'), doc<boolean>('paused')])
      if (state) state.paused = paused ?? false
      const r = await tick(state, snapshot, sources)
      await sql.begin(async (tx) => { await put(tx, 'state', r.state); await put(tx, 'snapshot', r.snapshot) })
      const tg = telegramOf(s)
      if (tg) {
        await tg.notify(r.state, r.trades)
        for (const n of r.notes) await tg.send({ text: `⚠️ ${n}` })
        const before = r.state.lastSummary
        await tg.dailySummary(r.state, r.snapshot, Date.now())
        if (r.state.lastSummary !== before) await put(sql, 'state', r.state)
      }
    } catch (e) {
      console.error('revisión fallida:', e instanceof Error ? e.message : e)
    } finally {
      await sql`update bot_lease set until = now() where id = 1`
    }
  }

  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    if (req.method === 'GET') {
      const [state, snapshot, paused] = await Promise.all([doc<BotState>('state'), doc<Snapshot>('snapshot'), doc<boolean>('paused')])
      if (!state || !snapshot) return json({ error: 'Todavía no hay datos.' }, 503)
      return json({ state, snapshot: { ...snapshot, paused: paused ?? false } }, 200, { 'cache-control': 'public, max-age=20' })
    }
    const route = new URL(req.url).pathname.split('/').pop()
    if (route === 'link' || route === 'order') {
      const body: any = await req.json().catch(() => null)
      if (route === 'link') {
        const token = /^\d{6}$/.test(body?.code ?? '') ? await link(body.code) : null
        return token ? json({ token }) : json({ error: 'El código no es correcto o ya venció. Pide otro en Telegram.' }, 400)
      }
      if (!(await linked(req))) return json({ error: 'Vincula este teléfono para operar.' }, 401)
      try {
        const o = parseOrder(body)
        const r = await order(o)
        if (r.done.trade) background((async () => { await telegramOf(await secrets())?.send({ text: tradeText(r.done.trade!, r.state.portfolios[0]) }) })().catch((e) => console.error(e instanceof Error ? e.message : e)))
        return json({ ...r.done, state: r.state, snapshot: r.snapshot })
      } catch (e) {
        if (e instanceof OrderError) return json({ error: e.message }, 400)
        console.error('orden fallida:', e instanceof Error ? e.message : e)
        return json({ error: 'No se pudo hacer la orden. Revisa tu cartera antes de repetirla.' }, 500)
      }
    }
    const s = await secrets()
    if (route === 'telegram') {
      if (!s.webhook_key || req.headers.get('x-telegram-bot-api-secret-token') !== s.webhook_key) return json({ error: 'no autorizado' }, 401)
      const [state, snapshot, paused] = await Promise.all([doc<BotState>('state'), doc<Snapshot>('snapshot'), doc<boolean>('paused')])
      const tg = telegramOf(s)
      const update = await req.json()
      if (tg && state && snapshot) {
        state.paused = paused ?? false
        const was = state.paused
        // Se contesta aparte: una orden puede esperar su turno y Telegram repetiría el mensaje.
        background((async () => {
          try { await tg.handle(update, state, snapshot, actions) } catch (e) { console.error(e instanceof Error ? e.message : e) }
          if (state.paused !== was) await put(sql, 'paused', state.paused)
        })())
      }
      return json({ ok: true })
    }
    if (!s.cron_key || req.headers.get('x-brockent-key') !== s.cron_key) return json({ error: 'no autorizado' }, 401)
    if (route === 'tick') { background(runTick(s)); return json({ ok: true }, 202) }
    if (route === 'setup') {
      const tg = telegramOf(s)
      if (!tg) return json({ error: 'falta el token de Telegram' }, 400)
      await tg.setWebhook(`${selfUrl}/telegram`, s.webhook_key)
      await tg.setCommands()
      return json({ ok: true })
    }
    return json({ error: 'no existe' }, 404)
  }
}
