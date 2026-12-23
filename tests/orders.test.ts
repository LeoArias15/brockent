import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createHandler } from '../bot/cloud.ts'
import { tick } from '../bot/engine.ts'
import { equityOf } from '../bot/broker.ts'
import { findByName, parseOrder, placeOrder } from '../bot/orders.ts'
import { answer } from '../bot/telegram.ts'
import { fakeSources, HOUR } from './helpers.ts'

const night = Date.UTC(2026, 5, 17, 3) // bolsas cerradas
const open = Date.UTC(2026, 5, 17, 15) // Nueva York abierta
const chart = async (s: string) => ({ bars: [], price: s === 'GBPMXN=X' ? 25 : s === 'MXN=X' ? 20 : 100, priceAt: open, splits: [] })
const start = () => tick(null, null, fakeSources(), night)
const buyBtc = { id: 'a', side: 'compra', symbol: 'BTCUSDT', amountMXN: 1000 } as const

describe('órdenes manuales', () => {
  it('compra y vende la mitad y el resto, con costos', async () => {
    const { state, snapshot } = await start(), p = state.portfolios[0], src = fakeSources()
    const b = await placeOrder(state, snapshot, buyBtc, src, night)
    expect(b.trade!.costsMXN).toBeGreaterThan(0); expect(p.cash).toBeCloseTo(9000); expect(p.positions[0].strategy).toBe('manual')
    const positionId = p.positions[0].id
    await placeOrder(state, snapshot, { id: 'b', side: 'venta', positionId, fraction: 0.5 }, src, night)
    expect(p.positions[0].costMXN).toBeCloseTo(500); expect(p.positions[0].halfSold).toBe(false)
    await placeOrder(state, snapshot, { id: 'c', side: 'venta', positionId, fraction: 1 }, src, night)
    expect(p.positions).toHaveLength(0); expect(p.cash).toBeLessThan(10000); expect(equityOf(p)).toBeCloseTo(p.cash)
    expect(p.cooldowns['BTCUSDT:tendencia']).toBeGreaterThan(night)
    expect(state.portfolios[1].trades).toHaveLength(0)
  })
  it('repetir la misma orden no compra dos veces', async () => {
    const { state, snapshot } = await start()
    await placeOrder(state, snapshot, buyBtc, fakeSources(), night); await placeOrder(state, snapshot, buyBtc, fakeSources(), night)
    expect(state.portfolios[0].trades).toHaveLength(1)
  })
  it('dos compras de lo mismo se suman', async () => {
    const { state, snapshot } = await start(), p = state.portfolios[0]
    await placeOrder(state, snapshot, buyBtc, fakeSources(), night); await placeOrder(state, snapshot, { ...buyBtc, id: 'z' }, fakeSources(), night)
    expect(p.positions).toHaveLength(1); expect(p.positions[0].costMXN).toBeCloseTo(2000)
  })
  it('rechaza sin efectivo, montos chicos y cosas desconocidas', async () => {
    const { state, snapshot } = await start(), go = (o: any) => placeOrder(state, snapshot, { ...buyBtc, ...o }, fakeSources(), night)
    await expect(go({ amountMXN: 10001 })).rejects.toThrow(/efectivo/); await expect(go({ amountMXN: 5 })).rejects.toThrow(/mínimo/)
    await expect(go({ symbol: 'NADA' })).rejects.toThrow(/No conozco/)
    expect(state.portfolios[0].cash).toBe(10000)
    for (const x of [null, {}, { ...buyBtc, amountMXN: NaN }, { id: 'x', side: 'venta', positionId: 'p', fraction: 2 }]) expect(() => parseOrder(x)).toThrow()
  })
  it('con la bolsa cerrada espera, y se hace al abrir', async () => {
    const { state, snapshot } = await start()
    const r = await placeOrder(state, snapshot, { ...buyBtc, symbol: 'AAPL' }, fakeSources(), night)
    expect(r.pending!.name).toBe('Apple'); expect(state.portfolios[0].trades).toHaveLength(0)
    const next = await tick(state, snapshot, fakeSources({ chart }), open)
    expect(next.state.pending).toHaveLength(0)
    expect(next.state.portfolios[0].positions.map((x) => [x.symbol, x.strategy])).toEqual([['AAPL', 'manual']])
  })
  it('se puede cancelar una orden en espera', async () => {
    const { state, snapshot } = await start()
    await placeOrder(state, snapshot, { ...buyBtc, symbol: 'AAPL' }, fakeSources(), night)
    await placeOrder(state, snapshot, { id: 'c', side: 'cancelar', orderId: 'a' }, fakeSources(), night)
    expect(state.pending).toHaveLength(0)
  })
  it('el bot no vende por su cuenta lo que compraste tú', async () => {
    const { state, snapshot } = await start()
    await placeOrder(state, snapshot, { ...buyBtc, symbol: 'DOGEUSDT' }, fakeSources(), night)
    state.portfolios[0].positions[0].peak = 1000
    const r = await tick(state, snapshot, fakeSources(), night + 100 * HOUR)
    expect(r.state.portfolios[0].positions).toHaveLength(1)
  })
  it('compra una moneda por su dirección con el nombre que da la fuente', async () => {
    const { state, snapshot } = await start(), pair = 'A'.repeat(40)
    const src = fakeSources({ dexPairs: async () => [{ symbol: 'REAL', chain: 'solana', pair, price: 1, liquidityUsd: 100000, url: 'https://dexscreener.com/x' } as any] })
    const r = await placeOrder(state, snapshot, { ...buyBtc, symbol: `FALSA@solana:${pair}` }, src, night)
    expect(r.trade!.name).toBe('REAL')
  })
  it('entiende nombres escritos', () => {
    expect(findByName('dólar')!.symbol).toBe('USDTMXN'); expect(findByName('btc')!.symbol).toBe('BTCUSDT'); expect(findByName('apple')!.symbol).toBe('AAPL'); expect(findByName('zzz')).toBeUndefined()
  })
  it('todos los botones de Telegram caben en su límite', async () => {
    const { catalog } = await import('../bot/orders.ts')
    for (const c of catalog) expect(Buffer.byteLength(`c:${c.symbol}:3000`)).toBeLessThanOrEqual(64)
  })
  it('compra y vende desde Telegram', async () => {
    const { state, snapshot } = await start()
    const act = { order: (o: any) => placeOrder(state, snapshot, o, fakeSources(), night), code: async () => '123456', unlink: async () => {} }
    const say = (t: string, id = t) => answer(t, state, snapshot, undefined, act, id)
    expect((await say('comprar btc 1,000')).text).toMatch(/Compraste Bitcoin/)
    const v = (await say('vender')).keyboard![0][0] as any
    expect((await say(v.callback_data)).text).toMatch(/Bitcoin/)
    expect((await say(`${v.callback_data}:100`)).text).toMatch(/Vendiste Bitcoin/)
    expect((await say('comprar btc 99999')).text).toMatch(/No se hizo/)
    expect((await say('/start vincular')).text).toMatch(/123456/)
  })
})

/** Base de datos mínima en memoria para las consultas de cloud.ts. */
function fakeSql() {
  const docs = new Map<string, any>(); let until = 0
  const sql: any = async (q: TemplateStringsArray, ...v: any[]) => {
    const s = q.join('?')
    if (/update bot_lease set until = now\(\) where/.test(s)) { until = 0; return [] }
    if (/update bot_lease/.test(s)) { if (until > Date.now()) return []; until = Date.now() + 60000; return [{ id: 1 }] }
    if (/insert into bot_docs/.test(s)) { docs.set(v[0], structuredClone(v[1])); return [] }
    const m = /key = '(\w+)'/.exec(s), key = m ? m[1] : v[0]
    if (/from bot_docs/.test(s)) return docs.has(key) ? [{ value: structuredClone(docs.get(key)) }] : []
    if (/vault/.test(s)) return [{ name: 'brockent_telegram_token', decrypted_secret: 'T' }, { name: 'brockent_telegram_chat', decrypted_secret: '42' }, { name: 'brockent_webhook_key', decrypted_secret: 'W' }]
    throw new Error(`consulta no prevista: ${s}`)
  }
  sql.begin = (f: any) => f(sql); sql.json = (x: any) => x
  return { sql, docs }
}

describe('permiso para operar desde la página', () => {
  let h: (r: Request) => Promise<Response>, docs: Map<string, any>, sent: string[], jobs: Promise<unknown>[]
  beforeEach(async () => {
    const f = fakeSql(); docs = f.docs; sent = []; jobs = []
    const { state, snapshot } = await start(); docs.set('state', state); docs.set('snapshot', snapshot); docs.set('paused', false)
    vi.stubGlobal('fetch', async (_u: any, o: any) => { sent.push(String(o?.body)); return new Response(JSON.stringify({ ok: true, result: [] })) })
    h = createHandler(f.sql, (p: any) => { jobs.push(p) }, 'https://x/bot', fakeSources()) as any
  })
  const post = (path: string, body: any, headers = {}) => h(new Request(`https://x/bot/${path}`, { method: 'POST', body: JSON.stringify(body), headers }))
  const code = async () => {
    await post('telegram', { update_id: 1, message: { text: 'vincular', chat: { id: 42, type: 'private' } } }, { 'x-telegram-bot-api-secret-token': 'W' })
    await Promise.all(jobs)
    return /<code>(\d{6})/.exec(sent.join())![1]
  }
  it('sin permiso no opera', async () => {
    expect((await post('order', buyBtc)).status).toBe(401)
    expect((await post('order', buyBtc, { 'x-brockent-device': 'inventado' })).status).toBe(401)
    expect(docs.get('state').portfolios[0].trades).toHaveLength(0)
  })
  it('el código sirve una vez y da permiso', async () => {
    const c = await code(), r = await post('link', { code: c })
    const { token } = await r.json() as any
    expect(token).toHaveLength(64); expect(JSON.stringify([...docs])).not.toContain(token)
    expect((await post('link', { code: c })).status).toBe(400)
    const done = await post('order', buyBtc, { 'x-brockent-device': token })
    expect(done.status).toBe(200); expect(docs.get('state').portfolios[0].trades).toHaveLength(1)
    const pub = await (await h(new Request('https://x/bot'))).text()
    expect(pub).not.toContain(token)
  })
  it('después de cinco intentos el código ya no sirve', async () => {
    const c = await code(), wrong = c === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) expect((await post('link', { code: wrong })).status).toBe(400)
    expect((await post('link', { code: c })).status).toBe(400)
  })
  it('un chat ajeno no recibe código', async () => {
    await post('telegram', { update_id: 1, message: { text: 'vincular', chat: { id: 7, type: 'private' } } }, { 'x-telegram-bot-api-secret-token': 'W' })
    await Promise.all(jobs); expect(docs.has('pair')).toBe(false)
  })
})
