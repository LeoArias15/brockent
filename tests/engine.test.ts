import { describe, expect, it } from 'vitest'
import { tick } from '../bot/engine.ts'
import { equityOf } from '../bot/broker.ts'
import { dailyBarClosed, isOpen } from '../bot/calendar.ts'
import { parseChart } from '../bot/sources/yahoo.ts'
import { parseFeed } from '../bot/sources/news.ts'
import { DAY, HOUR, bars, fakeSources, ticker } from './helpers.ts'

const now = Date.UTC(2026, 5, 17, 3) // miércoles, bolsas cerradas
const hot = { change24h: 0.3, volume24h: 1000 }
const pepe = (price: number, x = {}) => async (l: string[]) =>
  new Map(l.map((s) => [s, s === 'PEPEUSDT' ? ticker(price, { ...hot, ...x }) : ticker(s === 'USDTMXN' ? 20 : 10)]))

describe('revisión completa', () => {
  it('sin señales no opera y conserva los 10,000 pesos', async () => {
    const r = await tick(null, null, fakeSources(), now)
    expect(r.trades).toHaveLength(0)
    expect(equityOf(r.state.portfolios[0])).toBe(10_000)
    expect(equityOf(r.state.portfolios[1])).toBe(100_000)
  })

  it('compra una memecoin con señal y la vende a las 72 horas, sin pedir permiso', async () => {
    const a = await tick(null, null, fakeSources({ tickers: pepe(10) }), now)
    expect(a.trades.map((t) => [t.portfolio, t.trade.side, t.trade.symbol])).toEqual([['principal', 'compra', 'PEPEUSDT'], ['x10', 'compra', 'PEPEUSDT']])
    expect(a.state.portfolios[0].positions[0].costMXN).toBeCloseTo(250)
    const b = await tick(a.state, a.snapshot, fakeSources({ tickers: pepe(10) }), now + HOUR)
    expect(b.trades).toHaveLength(0)
    const c = await tick(b.state, b.snapshot, fakeSources({ tickers: pepe(11) }), now + 72 * HOUR)
    expect(c.trades[0].trade.side).toBe('venta')
    // Recién vendida: no la vuelve a comprar aunque siga la señal
    expect(c.trades.filter((t) => t.trade.side === 'compra')).toHaveLength(0)
  })

  it('en pausa no compra, pero sí vende', async () => {
    const a = await tick(null, null, fakeSources({ tickers: pepe(10) }), now)
    a.state.paused = true
    const b = await tick(a.state, a.snapshot, fakeSources({ tickers: pepe(5) }), now + HOUR)
    expect(b.trades.map((t) => t.trade.side)).toEqual(['venta', 'venta'])
    const empty = await tick(null, null, fakeSources(), now)
    empty.state.paused = true
    expect((await tick(empty.state, empty.snapshot, fakeSources({ tickers: pepe(10) }), now + HOUR)).trades).toHaveLength(0)
  })

  it('una noticia de peligro frena la compra', async () => {
    const news = async () => [{ id: '1', t: now - HOUR, title: 'Pepe hack', url: 'https://x', source: 'X', symbols: ['PEPEUSDT'], alert: true }]
    const r = await tick(null, null, fakeSources({ tickers: pepe(10), news }), now)
    expect(r.trades).toHaveLength(0)
    expect(r.snapshot.watch.find((w) => w.symbol === 'PEPEUSDT')?.blocked).toMatch(/noticia/)
  })

  it('si Binance falla no opera ni pierde la cartera', async () => {
    const a = await tick(null, null, fakeSources({ tickers: pepe(10) }), now)
    const b = await tick(a.state, a.snapshot, fakeSources({ tickers: async () => { throw new Error('caído') } }), now + 80 * HOUR)
    expect(b.trades).toHaveLength(0)
    expect(b.state.portfolios[0].positions).toHaveLength(1)
    expect(b.snapshot.errors.join()).toMatch(/Binance/)
  })

  it('no modifica el estado que recibe', async () => {
    const a = await tick(null, null, fakeSources(), now)
    const copy = JSON.stringify(a.state)
    await tick(a.state, a.snapshot, fakeSources({ tickers: pepe(10) }), now + HOUR)
    expect(JSON.stringify(a.state)).toBe(copy)
  })

  it('las acciones solo se compran con la bolsa abierta y precio reciente', async () => {
    const open = Date.UTC(2026, 5, 17, 15) // 11:00 en Nueva York
    const chart = (priceAt: number) => async (s: string) => {
      if (s === 'MXN=X') return { bars: [], price: 20, priceAt: 0, splits: [] }
      if (s === 'GBPMXN=X') return { bars: [], price: 25, priceAt: 0, splits: [] }
      if (s !== 'KO') throw new Error('sin datos')
      const b = bars(Array.from({ length: 400 }, (_, i) => 50 * 1.002 ** i), open - 12 * HOUR, DAY)
      return { bars: b, price: b.at(-1)!.c, priceAt, splits: [] }
    }
    expect((await tick(null, null, fakeSources({ chart: chart(open - 60_000) }), open)).trades[0]?.trade.symbol).toBe('KO')
    // Feriado: la bolsa «debería» estar abierta, pero el precio es de ayer
    expect((await tick(null, null, fakeSources({ chart: chart(open - DAY) }), open)).trades).toHaveLength(0)
    expect((await tick(null, null, fakeSources({ chart: chart(open - 60_000) }), open + 10 * HOUR)).trades).toHaveLength(0)
  })
})

describe('horarios', () => {
  it('conoce cada bolsa, incluido el horario de verano', () => {
    expect(isOpen('MX', Date.UTC(2026, 11, 22, 14, 29))).toBe(false)
    expect(isOpen('MX', Date.UTC(2026, 11, 22, 14, 31))).toBe(true)
    expect(isOpen('US', Date.UTC(2026, 6, 1, 13, 31))).toBe(true)
    expect(isOpen('UK', Date.UTC(2026, 6, 1, 7, 1))).toBe(true)
    expect(isOpen('AE', Date.UTC(2026, 6, 1, 6, 1))).toBe(true)
    expect(isOpen('US', Date.UTC(2026, 11, 26, 16))).toBe(false)
    expect(isOpen('crypto', 0)).toBe(true)
  })
  it('la vela de hoy no cuenta hasta que cierra la bolsa', () => {
    const openT = Date.UTC(2026, 11, 22, 14, 30)
    expect(dailyBarClosed('US', openT, openT + HOUR)).toBe(false)
    expect(dailyBarClosed('US', openT, openT + 7 * HOUR)).toBe(true)
  })
})

describe('fuentes', () => {
  it('Yahoo: peniques a libras, descarta velas vacías y errores de un día', () => {
    const t0 = Date.UTC(2026, 0, 5, 8) / 1000
    const r = parseChart({ chart: { result: [{ meta: { currency: 'GBp', regularMarketPrice: 1200, regularMarketTime: t0 }, timestamp: [0, 1, 2, 3, 4].map((i) => t0 + i * 86400),
      indicators: { quote: [{ close: [1000, null, 1010, 20, 1020], open: [1000, null, 1010, 20, 1020], high: [1000, null, 1010, 20, 1020], low: [1000, null, 1010, 20, 1020], volume: [1, null, 1, 1, 1] }] } }] } }, 'UK')
    expect(r.price).toBe(12)
    expect(r.bars.map((b) => +b.c.toFixed(6))).toEqual([10, 10.1, 10.2])
  })
  it('RSS: solo enlaces https, con marcas limpias', () => {
    const item = (l: string) => `<item><title><![CDATA[Bitcoin <b>hack</b> &amp; más]]></title><link>${l}</link><pubDate>${new Date(now).toUTCString()}</pubDate></item>`
    const r = parseFeed(item('https://a.b/c') + item('javascript:alert(1)'), 'X', now)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ title: 'Bitcoin hack & más', symbols: ['BTCUSDT'], alert: true })
  })
})
