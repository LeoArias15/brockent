import type { Bar, Market } from '../../shared/types.ts'
import { local, sessions } from '../calendar.ts'
import { getJson } from './http.ts'

export interface YahooChart {
  bars: Bar[]
  price: number
  priceAt: number
  splits: { t: number; ratio: number }[]
}

/** Convierte la respuesta de Yahoo: descarta velas sin cierre, une duplicados del día y pasa peniques a libras. */
export function parseChart(json: any, market?: Market): YahooChart {
  const r = json?.chart?.result?.[0]
  if (!r) throw new Error(json?.chart?.error?.description ?? 'Yahoo no devolvió datos')
  const k = r.meta.currency === 'GBp' ? 0.01 : 1
  const q = r.indicators.quote[0]
  const tz = (market && sessions[market]?.tz) ?? 'UTC'
  const bars: Bar[] = []
  let lastDate = ''
  ;(r.timestamp ?? []).forEach((ts: number, i: number) => {
    const c = q.close[i]
    if (c == null || !(c > 0)) return
    const bar: Bar = { t: ts * 1000, o: (q.open[i] ?? c) * k, h: (q.high[i] ?? c) * k, l: (q.low[i] ?? c) * k, c: c * k, v: q.volume[i] ?? 0 }
    const date = local(bar.t, tz).date
    if (date === lastDate) bars[bars.length - 1] = { ...bar, t: bars[bars.length - 1].t }
    else bars.push(bar)
    lastDate = date
  })
  dropGlitches(bars)
  return {
    bars, price: r.meta.regularMarketPrice * k, priceAt: r.meta.regularMarketTime * 1000,
    splits: Object.values(r.events?.splits ?? {}).map((s: any) => ({ t: s.date * 1000, ratio: s.numerator / s.denominator })),
  }
}

/** Quita velas de un solo día que saltan más de 35% y al día siguiente regresan: son errores de la fuente. */
export function dropGlitches(bars: Bar[]) {
  for (let i = bars.length - 2; i > 0; i--) {
    const a = bars[i - 1].c, b = bars[i].c, c = bars[i + 1].c
    if (Math.abs(b / a - 1) > 0.35 && Math.abs(c / a - 1) < 0.15) bars.splice(i, 1)
  }
}

export async function chart(symbol: string, range: string, market?: Market): Promise<YahooChart> {
  const path = `/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}&events=split`
  try {
    return parseChart(await getJson(`https://query1.finance.yahoo.com${path}`, { tries: 2 }), market)
  } catch {
    return parseChart(await getJson(`https://query2.finance.yahoo.com${path}`, { tries: 2 }), market)
  }
}
