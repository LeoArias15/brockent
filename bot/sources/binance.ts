import type { Bar } from '../../shared/types.ts'
import { getJson } from './http.ts'

/** Solo precios públicos: no usa claves ni toca ninguna cuenta. */
const API = 'https://data-api.binance.vision/api/v3'
const MS: Record<string, number> = { '5m': 300_000, '1h': 3_600_000, '1d': 86_400_000 }

const toBar = (k: any[]): Bar => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[7] })

/** Velas ya cerradas en `now`, de la más antigua a la más nueva. */
export async function closedBars(symbol: string, interval: '5m' | '1h' | '1d', limit: number, now = Date.now()): Promise<Bar[]> {
  const rows: any[] = await getJson(`${API}/klines?symbol=${symbol}&interval=${interval}&limit=${Math.min(limit, 1000)}`)
  return rows.filter((k) => k[6] < now).map(toBar)
}

export async function history(symbol: string, interval: '5m' | '1h' | '1d', from: number, to = Date.now()): Promise<Bar[]> {
  const span = MS[interval] * 1000
  const starts: number[] = []
  for (let t = from; t < to; t += span) starts.push(t)
  const out: Bar[] = []
  for (let i = 0; i < starts.length; i += 8) {
    const pages = await Promise.all(starts.slice(i, i + 8).map((s) =>
      getJson(`${API}/klines?symbol=${symbol}&interval=${interval}&limit=1000&startTime=${s}&endTime=${Math.min(s + span, to) - 1}`)))
    for (const p of pages) for (const k of p) if (k[6] < to) out.push(toBar(k))
  }
  return out
}

export interface Ticker { price: number; bid: number; ask: number; change24h: number; volume24h: number; at: number }

export async function tickers(symbols: string[]): Promise<Map<string, Ticker>> {
  const rows: any[] = await getJson(`${API}/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(symbols))}`)
  return new Map(rows.map((r) => [r.symbol, {
    price: +r.lastPrice, bid: +r.bidPrice, ask: +r.askPrice, change24h: +r.priceChangePercent / 100, volume24h: +r.quoteVolume, at: r.closeTime,
  }]))
}
