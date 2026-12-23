import type { BacktestSegment, Bar, Instrument, Portfolio, StrategyId } from '../shared/types.ts'
import { buy, equityOf, newPortfolio, room, sell, type Fx } from './broker.ts'
import { bucketOf, costs, spec } from './config.ts'
import {
  BREAKOUT_COOLDOWN_MS, MEME_COOLDOWN_MS, MOMENTUM_COOLDOWN_MS, TREND_COOLDOWN_BARS, breakoutEnter, breakoutExit, breakoutInd, breakoutScore, memeEnter, memeExit, momentumEnter,
  momentumExit, momentumScore,  trendEnter, trendExit, trendInd, trendScore,
} from './strategies.ts'

const DAY = 86_400_000

export interface Series { inst: Instrument; bars: Bar[] }
/** Tipo de cambio conocido en el momento t. */
export type FxAt = (t: number) => Fx

/** Decisión tomada con la vela i ya cerrada. */
interface Rules {
  id: StrategyId
  enter(k: number, i: number): number | null
  /** `price` es el cierre de la vela i. */
  exit(k: number, i: number, pos: { entry: number; peak: number; openedAt: number; halfSold: boolean }): { reason: string; fraction?: number } | null
  cooldownMs(k: number): number
}

export function rulesFor(id: StrategyId, series: Series[]): Rules {
  if (id === 'tendencia') {
    const ind = series.map((s) => trendInd(s.bars))
    return {
      id,
      enter: (k, i) => (trendEnter(series[k].bars, ind[k], i) ? trendScore(series[k].bars, i) : null),
      exit: (k, i) => (trendExit(series[k].bars, ind[k], i) ? { reason: 'promedio de 50 días' } : null),
      cooldownMs: (k) => (series[k].inst.market === 'crypto' ? TREND_COOLDOWN_BARS : 7) * DAY,
    }
  }
  if (id === 'impulso_mensual') {
    const ind = series.map((s) => trendInd(s.bars))
    return {
      id,
      enter: (k, i) => (momentumEnter(series[k].bars, ind[k], i) ? momentumScore(series[k].bars, i) : null),
      exit: (k, i) => (momentumExit(series[k].bars, ind[k], i) ? { reason: 'promedio de 200 días' } : null),
      cooldownMs: () => MOMENTUM_COOLDOWN_MS,
    }
  }
  if (id === 'ruptura_volumen') {
    const ind = series.map((s) => breakoutInd(s.bars))
    return {
      id,
      enter: (k, i) => (breakoutEnter(series[k].bars, ind[k], i) ? breakoutScore(ind[k], i) : null),
      exit: (k, i, p) => (breakoutExit(series[k].bars[i].c, p.peak) ? { reason: 'caída de 10%' } : null),
      cooldownMs: () => BREAKOUT_COOLDOWN_MS,
    }
  }
  // Memecoins con velas de 5 minutos: 288 por día. No hay historia del diferencial, así que se supone aceptable.
  const cum = series.map((s) => { const c = new Float64Array(s.bars.length + 1); s.bars.forEach((b, i) => { c[i + 1] = c[i] + b.v }); return c })
  const N = 288
  return {
    id,
    enter: (k, i) => {
      if (i < 21 * N) return null
      const b = series[k].bars, v24 = cum[k][i + 1] - cum[k][i + 1 - N]
      const avg = (cum[k][i + 1 - N] - cum[k][i + 1 - 21 * N]) / 20
      const m = { change24h: b[i].c / b[i - N].c - 1, volume24h: v24, avgDailyVolume20d: avg, spread: 0, historyDays: 21 }
      return memeEnter(m) ? v24 / avg : null
    },
    exit: (k, i, p) => {
      const b = series[k].bars[i]
      const e = memeExit({ price: b.c, entry: p.entry, peak: p.peak, heldMs: b.t - p.openedAt, halfSold: p.halfSold })
      return e && { reason: e.reason, fraction: e.part === 'mitad' ? 0.5 : undefined }
    },
    cooldownMs: () => MEME_COOLDOWN_MS,
  }
}

/**
 * Recorre el tiempo vela por vela. La señal sale del cierre anterior y la orden se llena en la apertura
 * siguiente, ventas antes que compras. Usa el mismo bróker ficticio, con los mismos límites y costos, que el bot en vivo.
 */
export function simulate(series: Series[], rules: Rules, fxAt: FxAt, from: number, to: number, scale: number): BacktestSegment {
  const bucket = bucketOf(series[0].inst.market)
  const capital = spec.limits_mxn[bucket].total * scale
  const p: Portfolio = newPortfolio('bt', 'bt', scale, from, 1)
  // Solo cuenta el dinero destinado a esta estrategia; la reserva se suma para que el límite de efectivo no la reduzca.
  const reserve = spec.limits_mxn.cash_reserve * scale
  p.cash = capital + reserve
  const idx = new Map(series.map((s, k) => [s.inst.symbol, k]))

  // Índice de velas por momento
  const events = new Map<number, [number, number][]>()
  series.forEach((s, k) => s.bars.forEach((b, i) => {
    if (b.t < from || b.t >= to || i === 0) return
    const e = events.get(b.t)
    if (e) e.push([k, i]); else events.set(b.t, [[k, i]])
  }))
  const times = [...events.keys()].sort((a, b) => a - b)

  // Comprar y mantener lo mismo en partes iguales. Se le cobran solo costos proporcionales, sin mínimos: es una vara exigente.
  const part = capital / series.length
  const hold = series.map((s) => ({ s, qty: 0, last: 0, cash: part }))

  const curve: BacktestSegment['curve'] = []
  let peakS = capital, peakB = capital, ddS = 0, ddB = 0, lastDay = -1
  const mark = (t: number) => {
    const fx = fxAt(t)
    const sVal = equityOf(p) - reserve
    let bVal = 0
    for (const h of hold) bVal += h.cash + h.qty * h.last * (fx[h.s.inst.currency] ?? 1)
    peakS = Math.max(peakS, sVal); peakB = Math.max(peakB, bVal)
    ddS = Math.max(ddS, 1 - sVal / peakS); ddB = Math.max(ddB, 1 - bVal / peakB)
    curve.push({ t, s: sVal, b: bVal })
  }

  for (const t of times) {
    const fx = fxAt(t)
    const ev = events.get(t)!
    for (const pos of [...p.positions]) {
      const e = ev.find(([k]) => series[k].inst.symbol === pos.symbol)
      if (!e) continue
      const [k, i] = e
      const bars = series[k].bars, prev = bars[i - 1]
      if (prev.t < pos.openedAt) continue
      pos.peak = Math.max(pos.peak, prev.c)
      const x = rules.exit(k, i - 1, { entry: pos.entryPrice, peak: pos.peak, openedAt: pos.openedAt, halfSold: pos.halfSold })
      if (x) sell(p, pos, { price: bars[i].o, fraction: x.fraction, reason: x.reason, now: t, fx, cooldownMs: rules.cooldownMs(k) })
    }
    const wants: { k: number; i: number; score: number }[] = []
    for (const [k, i] of ev) {
      const h = hold[k]
      if (h.qty === 0) {
        const c = costs[series[k].inst.market]
        const rate = (c.pct ?? 0.0005) + (c.buy_tax_pct ?? 0) + c.slippage
        h.qty = part / (1 + rate) / series[k].bars[i].o / (fx[series[k].inst.currency] ?? 1)
        h.cash = 0
      }
      const score = rules.enter(k, i - 1)
      if (score !== null) wants.push({ k, i, score })
    }
    wants.sort((a, b) => b.score - a.score)
    for (const w of wants) {
      const inst = series[w.k].inst
      if ((p.cooldowns[`${inst.symbol}:${rules.id}`] ?? 0) > t) continue
      const r = room(p, inst.market, inst.symbol)
      if ('blocked' in r) continue
      buy(p, { symbol: inst.symbol, name: inst.name, market: inst.market, currency: inst.currency, strategy: rules.id, price: series[w.k].bars[w.i].o, budgetMXN: r.budget, reason: '', now: t, fx })
    }
    for (const [k, i] of ev) {
      hold[k].last = series[k].bars[i].c
      const pos = p.positions.find((x) => idx.get(x.symbol) === k)
      if (pos) pos.valueMXN = pos.qty * series[k].bars[i].c * (fx[pos.currency] ?? 1)
    }
    const day = Math.floor(t / DAY)
    if (day !== lastDay) { mark(t); lastDay = day }
  }
  if (times.length) mark(times[times.length - 1])
  const end = curve.at(-1) ?? { t: to, s: capital, b: capital }
  const sells = p.trades.filter((x) => x.side === 'venta')
  const step = Math.max(1, Math.ceil(curve.length / 160))
  return {
    from: times[0] ?? from, to: end.t, returnPct: end.s / capital - 1, benchmarkPct: end.b / capital - 1, maxDrawdownPct: ddS, benchmarkDrawdownPct: ddB,
    trades: p.trades.length, winRatePct: sells.length ? sells.filter((x) => x.pnlMXN! > 0).length / sells.length : null,
    costsMXN: Math.round(p.costsPaid), finalMXN: Math.round(end.s),
    curve: curve.filter((_, i) => i % step === 0 || i === curve.length - 1).map((c) => ({ t: c.t, s: Math.round(c.s), b: Math.round(c.b) })),
  }
}
