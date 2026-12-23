import type { Market, Position } from '../shared/types.ts'
import { bucketOf } from './config.ts'
import { BREAKOUT_TRAIL, MEME_MAX_HOLD_MS } from './strategies.ts'

/**
 * Piloto automático: el bot vende una compra de Fabian con la misma regla que usa en las suyas.
 * El punto más alto y el tiempo cuentan desde que se activa, para que encenderlo no provoque una venta por algo que pasó antes.
 */
export type PilotKind = 'promedio' | 'caida' | 'memecoin'

export const pilotKind = (m: Market): PilotKind => (m === 'crypto' || m === 'fx' ? 'caida' : bucketOf(m) === 'memecoins' ? 'memecoin' : 'promedio')
/** Ninguna estrategia es para el dólar, que se mueve mucho menos que una criptomoneda: usa una caída más corta. */
export const pilotTrail = (m: Market) => (m === 'fx' ? 0.97 : BREAKOUT_TRAIL)
export const MEME_TRAIL = 0.75

/** La regla en palabras, igual en la página y en Telegram. */
export const pilotRule = (m: Market): string => ({
  promedio: 'Revisa la acción una vez al mes y la vende si quedó debajo de su promedio de 200 días.',
  caida: m === 'fx' ? 'Ninguna de sus reglas es para el dólar, así que usa una sencilla: lo vende si baja 3% desde su punto más alto.' : 'La vende si cae 10% desde el precio más alto que alcance desde que lo activas.',
  memecoin: 'Vende la mitad si duplica tu precio de compra, todo si cae 25% desde su punto más alto, y siempre a las 72 horas.',
}[pilotKind(m)])

/** Precios y fecha en que vendería. `stop` es el de abajo; `half`, donde vende la mitad. */
export interface Levels { stop?: number; peak?: number; half?: number; until?: number; monthly?: boolean }

export function pilotLevels(market: Market, entry: number, peak: number, average: number | null | undefined, since: number, halfSold = false): Levels {
  const kind = pilotKind(market)
  if (kind === 'promedio') return { monthly: true, ...(average ? { stop: average } : {}) }
  if (kind === 'caida') return { stop: pilotTrail(market) * peak, peak }
  return { stop: MEME_TRAIL * peak, peak, until: since + MEME_MAX_HOLD_MS, ...(halfSold ? {} : { half: 2 * entry }) }
}

/** Dónde vendería el bot esta posición, sea suya o con piloto automático. Vacío si solo la vende Fabian. */
export function sellLevels(x: Position, average?: number | null): Levels {
  const peak = Math.max(x.auto?.peak ?? x.peak, x.lastPrice)
  switch (x.strategy) {
    case 'manual': return x.auto ? pilotLevels(x.market, x.entryPrice, peak, average, x.auto.since, x.halfSold) : {}
    case 'salto_memecoin': return pilotLevels('memecoins', x.entryPrice, peak, null, x.openedAt, x.halfSold)
    case 'ruptura_volumen': return { stop: BREAKOUT_TRAIL * peak, peak }
    case 'impulso_mensual': return { monthly: true, ...(average ? { stop: average } : {}) }
    case 'tendencia': return average ? { stop: average } : {}
  }
}
