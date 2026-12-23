import { describe, expect, it } from 'vitest'
import { tick } from '../bot/engine.ts'
import { reservedMXN, placeOrder, parseOrder } from '../bot/orders.ts'
import { sellLevels } from '../bot/autopilot.ts'
import { answer } from '../bot/telegram.ts'
import type { Bar } from '../shared/types.ts'
import { bars, DAY, fakeSources, HOUR, ticker } from './helpers.ts'

const night = Date.UTC(2026, 11, 23, 3)
const MIN = 60_000
const start = () => tick(null, null, fakeSources(), night)
/** Precio de un símbolo en Binance; las velas de una hora y cinco minutos traen los cierres dados. */
const binance = (symbol: string, price: number, closes: number[] = []) => fakeSources({
  tickers: async (l) => new Map(l.map((s) => [s, ticker(s === symbol ? price : s === 'USDTMXN' ? 20 : 10)])),
  closedBars: async (s, interval, limit, now) => {
    const step = interval === '1h' ? HOUR : interval === '1d' ? DAY : 5 * MIN
    return bars([...new Array(Math.min(limit, 700)).fill(10), ...(s === symbol && interval !== '1d' ? closes : [])], now, step)
  },
})
const bought = async (symbol: string, auto = true) => {
  const s = await start()
  await placeOrder(s.state, s.snapshot, { id: 'a', side: 'compra', symbol, amountMXN: 1000, auto }, fakeSources(), night)
  return s
}
const mainTrades = (r: Awaited<ReturnType<typeof tick>>) => r.trades.filter((t) => t.portfolio === 'principal').map((t) => t.trade)

describe('piloto automático', () => {
  it('apagado no vende; encendido vende a 10% del punto más alto', async () => {
    const off = await bought('SOLUSDT', false)
    expect(mainTrades(await tick(off.state, off.snapshot, binance('SOLUSDT', 5, [5]), night + 3 * HOUR))).toHaveLength(0)
    const on = await bought('SOLUSDT')
    const same = await tick(on.state, on.snapshot, binance('SOLUSDT', 9.2, [9.2]), night + 3 * HOUR)
    expect(mainTrades(same)).toHaveLength(0)
    const up = await tick(on.state, on.snapshot, binance('SOLUSDT', 20, [20]), night + 3 * HOUR)
    expect(sellLevels(up.state.portfolios[0].positions[0]).stop).toBeCloseTo(18)
    const r = await tick(up.state, up.snapshot, binance('SOLUSDT', 17.9, [20, 17.9]), night + 4 * HOUR)
    expect(mainTrades(r)[0]).toMatchObject({ side: 'venta', symbol: 'SOLUSDT', reason: 'Piloto automático: cayó 10% desde su punto más alto.' })
    expect(mainTrades(r)[0].manual).toBeUndefined()
    expect(r.state.portfolios[0].cooldowns['SOLUSDT:ruptura_volumen']).toBeGreaterThan(night + DAY)
  })
  it('activarlo después no vende por una caída anterior', async () => {
    const { state, snapshot } = await bought('BTCUSDT', false), pos = state.portfolios[0].positions[0]
    pos.peak = 1000
    await placeOrder(state, snapshot, { id: 'p', side: 'piloto', positionId: pos.id, on: true }, fakeSources(), night + HOUR)
    const r = await tick(state, snapshot, binance('BTCUSDT', 10, [100, 10]), night + 90 * MIN)
    expect(mainTrades(r)).toHaveLength(0)
    await placeOrder(r.state, r.snapshot, { id: 'q', side: 'piloto', positionId: pos.id, on: false }, fakeSources(), night + 2 * HOUR)
    expect(r.state.portfolios[0].positions[0].auto).toBeUndefined()
  })
  it('memecoin: mitad al duplicar y el resto a las 72 horas', async () => {
    const { state, snapshot } = await bought('PEPEUSDT')
    const a = await tick(state, snapshot, binance('PEPEUSDT', 21), night + HOUR)
    expect(mainTrades(a)[0].reason).toMatch(/duplicó/)
    expect(a.state.portfolios[0].positions).toHaveLength(1)
    const b = await tick(a.state, a.snapshot, binance('PEPEUSDT', 21), night + 72 * HOUR)
    expect(mainTrades(b)[0].reason).toMatch(/72 horas/)
    expect(b.state.portfolios[0].positions).toHaveLength(0)
  })
  it('dólar: vende al bajar 3%', async () => {
    const { state, snapshot } = await bought('USDTMXN')
    expect(mainTrades(await tick(state, snapshot, binance('USDTMXN', 19.5), night + HOUR))).toHaveLength(0)
    expect(mainTrades(await tick(state, snapshot, binance('USDTMXN', 19.3), night + HOUR))[0].reason).toMatch(/3%/)
  })
  it('acción: solo en la revisión mensual y debajo de su promedio', async () => {
    const buyAt = Date.UTC(2026, 11, 23, 16)
    const src = (now: number, price: number) => fakeSources({ chart: async (s) => {
      if (s === 'MXN=X' || s === 'GBPMXN=X') return { bars: [], price: 20, priceAt: now, splits: [] }
      if (s !== 'KO') throw new Error('sin datos')
      return { bars: bars([...new Array(300).fill(100), ...new Array(8).fill(price)], now - 7 * HOUR, DAY), price, priceAt: now - 15 * MIN, splits: [] }
    } })
    const s = await tick(null, null, src(buyAt, 100), buyAt)
    await placeOrder(s.state, s.snapshot, { id: 'k', side: 'compra', symbol: 'KO', amountMXN: 1000, auto: true }, src(buyAt, 100), buyAt)
    const dec = Date.UTC(2026, 11, 29, 16), jan = Date.UTC(2027, 0, 5, 16)
    const a = await tick(s.state, s.snapshot, src(dec, 80), dec)
    expect(mainTrades(a)).toHaveLength(0)
    expect(a.snapshot.watch.find((w) => w.symbol === 'KO')!.average).toBeGreaterThan(99)
    const b = await tick(a.state, a.snapshot, src(jan, 80), jan)
    expect(mainTrades(b)[0]).toMatchObject({ side: 'venta', symbol: 'KO' })
  })
  it('no se puede activar en una compra del bot, y la orden se valida', async () => {
    const { state, snapshot } = await bought('BTCUSDT'), pos = state.portfolios[0].positions[0]
    pos.strategy = 'tendencia'
    await expect(placeOrder(state, snapshot, { id: 'p', side: 'piloto', positionId: pos.id, on: true }, fakeSources(), night)).rejects.toThrow(/ya la vigila/)
    expect(() => parseOrder({ id: 'x', side: 'piloto', positionId: 'p', on: 'si' })).toThrow()
    expect(parseOrder({ id: 'x', side: 'compra', symbol: 'A', amountMXN: 100, auto: 'x' })).not.toHaveProperty('auto')
  })
  it('se enciende y apaga desde Telegram', async () => {
    const { state, snapshot } = await bought('BTCUSDT', false), pos = state.portfolios[0].positions[0]
    const act = { order: (o: any) => placeOrder(state, snapshot, o, fakeSources(), night), code: async () => '', unlink: async () => {} }
    const say = (t: string) => answer(t, state, snapshot, undefined, act, t)
    const item = (await say('piloto')).keyboard![0][0] as any
    expect((await say(item.callback_data)).text).toMatch(/apagado[\s\S]*Vende todo si baja a: <b>9.00 USD/)
    expect((await say(`${item.callback_data}:1`)).text).toMatch(/activado/)
    expect(pos.auto).toBeDefined()
    await say(`${item.callback_data}:0`); expect(pos.auto).toBeUndefined()
    expect((await say('comprar sol 500')).keyboard![0][0].text).toMatch(/Activar/)
  })
})

describe('aperturas del 23 de diciembre', () => {
  const rising = (end: number): Bar[] => bars(Array.from({ length: 400 }, (_, i) => 50 * 1.002 ** i), end, DAY)
  /** Todas las acciones cumplen la regla. Los precios llegan con 15 minutos de retraso, como los reales. */
  const market = (now: number, opened: number, yesterday: number) => fakeSources({ chart: async (s) => {
    if (s === 'MXN=X' || s === 'GBPMXN=X') return { bars: [], price: s === 'MXN=X' ? 20 : 25, priceAt: now, splits: [] }
    const b = rising(yesterday), at = now - 15 * MIN
    return { bars: b, price: b.at(-1)!.c, priceAt: at >= opened ? at : yesterday, splits: [] }
  } })
  const cases = [['UK', 'SHEL.L', Date.UTC(2026, 11, 23, 8)], ['US', 'AAPL', Date.UTC(2026, 11, 23, 14, 30)], ['MX', 'WALMEX.MX', Date.UTC(2026, 11, 23, 14, 30)]] as const
  it.each(cases)('%s: tu orden y la del bot se hacen con el primer precio del día', async (m, symbol, opened) => {
    const y = opened - 16 * HOUR, src = (t: number) => market(t, opened, y)
    let r = await tick(null, null, src(opened - 10 * MIN), opened - 10 * MIN)
    const main = () => r.state.portfolios[0]
    main().positions = []; main().cash = 10_000 // sin lo que Dubái ya haya comprado
    await placeOrder(r.state, r.snapshot, { id: 'o', side: 'compra', symbol, amountMXN: 1500, auto: true }, src(opened - 10 * MIN), opened - 10 * MIN)
    expect(reservedMXN(r.state)).toBe(1500)
    r = await tick(r.state, r.snapshot, src(opened + 5 * MIN), opened + 5 * MIN)
    expect(mainTrades(r).filter((t) => t.market === m)).toHaveLength(0)
    r = await tick(r.state, r.snapshot, src(opened + 15 * MIN), opened + 15 * MIN)
    const done = mainTrades(r).filter((t) => t.market === m)
    expect(done[0]).toMatchObject({ symbol, strategy: 'manual', orderId: 'o', reason: 'La pediste tú; esperaba a que abriera su bolsa.' })
    expect(done[1]).toMatchObject({ strategy: 'impulso_mensual' })
    expect(done).toHaveLength(2)
    expect(r.state.pending).toHaveLength(0)
    expect(main().positions.find((x) => x.symbol === symbol)!.auto).toBeDefined()
    expect(main().cash).toBeGreaterThanOrEqual(500)
  })
  it('lo apartado para tu orden de Nueva York no lo gasta el bot en Londres', async () => {
    const opened = cases[0][2], src = (t: number) => market(t, opened, opened - 16 * HOUR)
    let r = await tick(null, null, src(opened - 10 * MIN), opened - 10 * MIN)
    const p = r.state.portfolios[0]; p.positions = []; p.cash = 4000
    await placeOrder(r.state, r.snapshot, { id: 'o', side: 'compra', symbol: 'AAPL', amountMXN: 3500 }, src(opened), opened - 10 * MIN)
    await expect(placeOrder(r.state, r.snapshot, { id: 'x', side: 'compra', symbol: 'MSFT', amountMXN: 1000 }, src(opened), opened - 10 * MIN)).rejects.toThrow(/apartados/)
    r = await tick(r.state, r.snapshot, src(opened + 20 * MIN), opened + 20 * MIN)
    expect(mainTrades(r)).toHaveLength(0)
    expect(r.state.pending).toHaveLength(1)
  })
})
