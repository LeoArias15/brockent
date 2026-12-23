import type { BotState, Snapshot } from '../shared/types.ts'
import { tick } from './engine.ts'
import { sources } from './sources/index.ts'
import { Telegram } from './telegram.ts'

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
 *  POST /setup       registra la dirección en Telegram; se usa al instalar o al cambiar el token
 */
export function createHandler(sql: Sql, background: (p: Promise<unknown>) => void, selfUrl: string) {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': '*' }
  const json = (x: unknown, status = 200, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json', ...cors, ...extra } })

  const doc = async <T,>(key: string): Promise<T | null> => (await sql`select value from bot_docs where key = ${key}`)[0]?.value ?? null
  const put = (db: Sql, key: string, value: unknown) =>
    db`insert into bot_docs (key, value, updated_at) values (${key}, ${db.json(value)}, now()) on conflict (key) do update set value = excluded.value, updated_at = now()`
  const secrets = async (): Promise<Record<string, string>> =>
    Object.fromEntries((await sql`select name, decrypted_secret from vault.decrypted_secrets where name like 'brockent_%'`).map((r) => [r.name.slice(9), r.decrypted_secret]))
  const telegramOf = (s: Record<string, string>) => (s.telegram_token ? new Telegram(s.telegram_token, s.telegram_chat) : null)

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
      const [state, snapshot, paused, backtest] = await Promise.all([doc<BotState>('state'), doc<Snapshot>('snapshot'), doc<boolean>('paused'), doc('backtest')])
      if (!state || !snapshot) return json({ error: 'Todavía no hay datos.' }, 503)
      return json({ state, snapshot: { ...snapshot, paused: paused ?? false }, backtest }, 200, { 'cache-control': 'public, max-age=20' })
    }
    const s = await secrets()
    const route = new URL(req.url).pathname.split('/').pop()
    if (route === 'telegram') {
      if (!s.webhook_key || req.headers.get('x-telegram-bot-api-secret-token') !== s.webhook_key) return json({ error: 'no autorizado' }, 401)
      const [state, snapshot, paused] = await Promise.all([doc<BotState>('state'), doc<Snapshot>('snapshot'), doc<boolean>('paused')])
      const tg = telegramOf(s)
      const update = await req.json()
      if (tg && state && snapshot) {
        state.paused = paused ?? false
        const was = state.paused
        try { await tg.handle(update, state, snapshot) } catch (e) { console.error(e instanceof Error ? e.message : e) }
        if (state.paused !== was) await put(sql, 'paused', state.paused)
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
