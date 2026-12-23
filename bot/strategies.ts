import type { Bar, Check, Signal } from '../shared/types.ts'
import { priorMax, rollingSum, sma } from './indicators.ts'

/**
 * Las mismas funciones se usan en vivo y en las pruebas con el pasado.
 * Todas miran solo velas cerradas: la señal de la vela i se ejecuta después de i.
 */

const HOUR = 3_600_000
const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`

// ---------- Tendencia (diaria) ----------

export interface TrendInd { sma50: number[]; sma200: number[] }
export const trendInd = (bars: Bar[]): TrendInd => {
  const c = bars.map((b) => b.c)
  return { sma50: sma(c, 50), sma200: sma(c, 200) }
}
export const TREND_MIN_BARS = 200
export const TREND_COOLDOWN_BARS = 5

export function trendEnter(bars: Bar[], ind: TrendInd, i: number): boolean {
  if (i < TREND_MIN_BARS - 1) return false
  const c = bars[i].c
  return c > ind.sma200[i] && ind.sma50[i] > ind.sma200[i] && c > ind.sma50[i]
}
export const trendExit = (bars: Bar[], ind: TrendInd, i: number): boolean =>
  i >= 49 && bars[i].c < ind.sma50[i]
/** Rendimiento de 126 velas; sirve para elegir cuando hay varias señales. */
export const trendScore = (bars: Bar[], i: number): number =>
  i >= 126 ? bars[i].c / bars[i - 126].c - 1 : -Infinity

export function trendSignal(bars: Bar[]): Signal {
  const ind = trendInd(bars)
  const i = bars.length - 1
  if (bars.length < TREND_MIN_BARS) {
    return {
      strategy: 'tendencia', enter: false, score: 0, reason: 'Todavía no tiene 200 días de historia.',
      checks: [{ label: 'Historia suficiente', ok: false, detail: `${bars.length} de 200 días` }],
    }
  }
  const c = bars[i].c, a = ind.sma50[i], b = ind.sma200[i]
  const checks: Check[] = [
    { label: 'Precio arriba del promedio de 200 días', ok: c > b, detail: pct(c / b - 1) },
    { label: 'Promedio de 50 días arriba del de 200', ok: a > b, detail: pct(a / b - 1) },
    { label: 'Precio arriba del promedio de 50 días', ok: c > a, detail: pct(c / a - 1) },
  ]
  const enter = trendEnter(bars, ind, i)
  const score = trendScore(bars, i)
  return {
    strategy: 'tendencia', enter, score, checks,
    reason: enter
      ? `Tendencia al alza: ${pct(c / b - 1)} sobre su promedio de 200 días y ${pct(score)} en seis meses.`
      : `Falta: ${checks.filter((k) => !k.ok).map((k) => k.label.toLowerCase()).join('; ')}.`,
  }
}

// ---------- Impulso mensual (acciones) ----------

/**
 * Una vez al mes compra lo que más subió en el último año (sin contar el mes más reciente), solo si sigue arriba de
 * sus promedios. Revisar poco reduce las comisiones, que es lo que hundió a la regla diaria en acciones.
 */
export const MOMENTUM_MIN_BARS = 253
export const MOMENTUM_COOLDOWN_MS = 7 * 24 * HOUR

/** ¿Es la primera vela de su mes? */
export const isMonthCheck = (bars: Bar[], i: number) =>
  i > 0 && new Date(bars[i].t).getUTCMonth() !== new Date(bars[i - 1].t).getUTCMonth()
export const momentumScore = (bars: Bar[], i: number) => bars[i - 21].c / bars[i - 252].c - 1

export function momentumEnter(bars: Bar[], ind: TrendInd, i: number): boolean {
  if (i < MOMENTUM_MIN_BARS - 1 || !isMonthCheck(bars, i)) return false
  return bars[i].c > ind.sma200[i] && ind.sma50[i] > ind.sma200[i] && momentumScore(bars, i) > 0
}
export const momentumExit = (bars: Bar[], ind: TrendInd, i: number) => isMonthCheck(bars, i) && bars[i].c < ind.sma200[i]

/** Índice de la última revisión mensual, o -1. */
export function lastMonthCheck(bars: Bar[]): number {
  for (let i = bars.length - 1; i > 0; i--) if (isMonthCheck(bars, i)) return i
  return -1
}

export function momentumSignal(bars: Bar[]): Signal {
  const ind = trendInd(bars), i = lastMonthCheck(bars), last = bars.length - 1
  if (i < MOMENTUM_MIN_BARS - 1) {
    return {
      strategy: 'impulso_mensual', enter: false, score: 0, reason: 'Todavía no tiene un año de historia.',
      checks: [{ label: 'Un año de historia', ok: false, detail: `${bars.length} días` }],
    }
  }
  const c = bars[i].c, a = ind.sma50[i], b = ind.sma200[i], score = momentumScore(bars, i)
  const checks: Check[] = [
    { label: 'Subió en el último año', ok: score > 0, detail: pct(score) },
    { label: 'Precio arriba del promedio de 200 días', ok: c > b, detail: pct(c / b - 1) },
    { label: 'Promedio de 50 días arriba del de 200', ok: a > b, detail: pct(a / b - 1) },
  ]
  // Si después de la revisión perdió su promedio, ya no se compra a medio mes.
  const still = bars[last].c > ind.sma200[last]
  if (!still) checks.push({ label: 'Sigue arriba de su promedio hoy', ok: false, detail: pct(bars[last].c / ind.sma200[last] - 1) })
  const enter = still && momentumEnter(bars, ind, i)
  return {
    strategy: 'impulso_mensual', enter, score, checks,
    reason: enter
      ? `De las que más suben: ${pct(score)} en un año, y sigue arriba de su promedio de 200 días.`
      : `Falta: ${checks.filter((k) => !k.ok).map((k) => k.label.toLowerCase()).join('; ')}.`,
  }
}

// ---------- Ruptura con volumen (cada hora) ----------

export interface BreakoutInd { prior: number[]; vol24: number[]; volBase: number[] }
export const BREAKOUT_MIN_BARS = 504
export const BREAKOUT_COOLDOWN_MS = 24 * HOUR
export const BREAKOUT_TRAIL = 0.9

export function breakoutInd(bars: Bar[]): BreakoutInd {
  const vol24 = rollingSum(bars.map((b) => b.v), 24)
  const sum480 = rollingSum(bars.map((b) => b.v), 480)
  return {
    prior: priorMax(bars.map((b) => b.h), 480),
    vol24,
    // Promedio diario de las 480 velas anteriores a las últimas 24.
    volBase: bars.map((_, i) => (i >= 24 ? sum480[i - 24] / 20 : NaN)),
  }
}
export function breakoutEnter(bars: Bar[], ind: BreakoutInd, i: number): boolean {
  return i >= BREAKOUT_MIN_BARS - 1 && bars[i].c > ind.prior[i] && ind.vol24[i] >= 2 * ind.volBase[i]
}
export const breakoutScore = (ind: BreakoutInd, i: number) => ind.vol24[i] / ind.volBase[i]
export const breakoutExit = (close: number, peak: number) => close <= BREAKOUT_TRAIL * peak

export function breakoutSignal(bars: Bar[]): Signal {
  const i = bars.length - 1
  if (bars.length < BREAKOUT_MIN_BARS) {
    return {
      strategy: 'ruptura_volumen', enter: false, score: 0, reason: 'Todavía no tiene 21 días de historia.',
      checks: [{ label: 'Historia suficiente', ok: false, detail: `${bars.length} de ${BREAKOUT_MIN_BARS} horas` }],
    }
  }
  const ind = breakoutInd(bars)
  const c = bars[i].c, ratio = breakoutScore(ind, i)
  const checks: Check[] = [
    { label: 'Supera su máximo de 20 días', ok: c > ind.prior[i], detail: pct(c / ind.prior[i] - 1) },
    { label: 'Volumen de al menos el doble de lo normal', ok: ratio >= 2, detail: `${ratio.toFixed(1)} veces` },
  ]
  const enter = breakoutEnter(bars, ind, i)
  return {
    strategy: 'ruptura_volumen', enter, score: ratio, checks,
    reason: enter
      ? `Rompió su máximo de 20 días con ${ratio.toFixed(1)} veces su volumen normal.`
      : `Falta: ${checks.filter((k) => !k.ok).map((k) => k.label.toLowerCase()).join('; ')}.`,
  }
}

// ---------- Salto de memecoin ----------

export const MEME_COOLDOWN_MS = 72 * HOUR
export const MEME_MAX_HOLD_MS = 72 * HOUR

export interface MemeInput { change24h: number; volume24h: number; avgDailyVolume20d: number; spread: number; historyDays: number }
export const memeEnter = (m: MemeInput) =>
  m.historyDays >= 21 && m.change24h >= 0.2 && m.change24h <= 0.6 &&
  m.volume24h >= 3 * m.avgDailyVolume20d && m.spread <= 0.005

export function memeSignal(m: MemeInput): Signal {
  const ratio = m.avgDailyVolume20d > 0 ? m.volume24h / m.avgDailyVolume20d : 0
  const checks: Check[] = [
    { label: 'Al menos 21 días de historia', ok: m.historyDays >= 21, detail: `${Math.floor(m.historyDays)} días` },
    { label: 'Sube entre 20% y 60% en 24 horas', ok: m.change24h >= 0.2 && m.change24h <= 0.6, detail: pct(m.change24h) },
    { label: 'Volumen de al menos el triple de lo normal', ok: ratio >= 3, detail: `${ratio.toFixed(1)} veces` },
    { label: 'Diferencia compra-venta de 0.5% o menos', ok: m.spread <= 0.005, detail: `${(m.spread * 100).toFixed(2)}%` },
  ]
  const enter = memeEnter(m)
  return {
    strategy: 'salto_memecoin', enter, score: ratio, checks,
    reason: enter
      ? `Subió ${(m.change24h * 100).toFixed(1)}% en 24 horas con ${ratio.toFixed(1)} veces su volumen normal.`
      : `Falta: ${checks.filter((k) => !k.ok).map((k) => k.label.toLowerCase()).join('; ')}.`,
  }
}

/** Orden fijo: tiempo, caída desde el máximo, y luego vender la mitad al duplicar. */
export function memeExit(p: { price: number; entry: number; peak: number; heldMs: number; halfSold: boolean }):
  { part: 'todo' | 'mitad'; reason: string } | null {
  if (p.heldMs >= MEME_MAX_HOLD_MS) return { part: 'todo', reason: 'Cumplió 72 horas, el máximo para una memecoin.' }
  if (p.price <= 0.75 * p.peak) return { part: 'todo', reason: 'Cayó 25% o más desde su punto más alto.' }
  if (!p.halfSold && p.price >= 2 * p.entry) return { part: 'mitad', reason: 'Duplicó su precio: vende la mitad.' }
  return null
}
