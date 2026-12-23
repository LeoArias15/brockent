import type { Bar, Portfolio } from '../shared/types.ts'
import type { Sources } from '../bot/engine.ts'
import type { Ticker } from '../bot/sources/binance.ts'
import { pool } from '../bot/sources/http.ts'
import { newPortfolio } from '../bot/broker.ts'

export const HOUR = 3_600_000
export const DAY = 24 * HOUR
export const fx = { USD: 20, USDT: 20, GBP: 25, AED: 20 / 3.6725 }
export const bar = (t: number, c: number, v = 100): Bar => ({ t, o: c, h: c, l: c, c, v })
/** Velas consecutivas que terminan justo antes de `end`. */
export const bars = (closes: number[], end: number, step: number, v = 100) => closes.map((c, i) => bar(end - (closes.length - i) * step, c, v))
export const wallet = (scale = 1): Portfolio => newPortfolio('t', 't', scale, 0, 20)

export const ticker = (price: number, x: Partial<Ticker> = {}): Ticker => ({ price, bid: price, ask: price * 1.0001, change24h: 0, volume24h: 100, at: 0, ...x })

/** Fuentes sin red: todo quieto, sin señales, salvo lo que cada prueba cambie. */
export function fakeSources(over: Partial<Sources> = {}): Sources {
  return {
    chart: async (s) => {
      if (s === 'MXN=X') return { bars: [], price: 20, priceAt: 0, splits: [] }
      if (s === 'GBPMXN=X') return { bars: [], price: 25, priceAt: 0, splits: [] }
      throw new Error('sin datos')
    },
    closedBars: async (_s, interval, limit, now) => bars(new Array(Math.min(limit, 700)).fill(10), now, interval === '1h' ? HOUR : interval === '1d' ? DAY : 300_000),
    tickers: async (l) => new Map(l.map((s) => [s, ticker(s === 'USDTMXN' ? 20 : 10)])),
    trending: async () => [], passesFilters: () => true, dexPairs: async () => [], dailyVolume: async () => ({ avg: 0, days: 0 }), news: async () => [], pool, ...over,
  }
}
