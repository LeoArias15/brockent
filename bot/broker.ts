import type { Bucket, Market, Portfolio, Position, StrategyId, Trade } from '../shared/types.ts'
import { bucketOf, costs, spec } from './config.ts'

export type Fx = Record<string, number>

/** Pesos por una unidad de la moneda. Falla en lugar de inventar un tipo de cambio. */
export function rate(fx: Fx, ccy: string): number {
  if (ccy === 'MXN') return 1
  const r = fx[ccy]
  if (!(r > 0)) throw new Error(`Falta el tipo de cambio de ${ccy}`)
  return r
}

/** Comisión e impuesto en MXN de una orden, sin contar el deslizamiento, que va en el precio. */
export function orderCost(market: Market, side: 'compra' | 'venta', grossMXN: number, qty: number, fx: Fx): number {
  const c = costs[market]
  if (!c) throw new Error(`Sin costos definidos para ${market}`)
  let fee = c.per_share !== undefined ? c.per_share * qty * rate(fx, c.min_ccy!) : (c.pct ?? 0) * grossMXN
  if (c.min) fee = Math.max(fee, c.min * rate(fx, c.min_ccy!))
  // El tope de EE. UU. reduce incluso el mínimo cuando la orden es muy pequeña.
  if (c.max_pct) fee = Math.min(fee, c.max_pct * grossMXN)
  if (side === 'compra' && c.buy_tax_pct) fee += c.buy_tax_pct * grossMXN
  return fee
}

/** Precio que de verdad se pagaría: siempre un poco peor que el visto en pantalla. */
export function fillPrice(market: Market, side: 'compra' | 'venta', price: number, liq?: { usd: number; orderUsd: number }): number {
  let slip = costs[market].slippage
  if (liq) slip += liq.orderUsd / (liq.usd / 2 + liq.orderUsd)
  return side === 'compra' ? price * (1 + slip) : price * (1 - Math.min(slip, 1))
}

export function newPortfolio(id: string, name: string, scale: number, now: number, usdMxn: number): Portfolio {
  const initialCash = spec.initial_cash * scale
  return {
    id, name, scale, initialCash, cash: initialCash, createdAt: now, positions: [], trades: [],
    equity: [{ t: now, v: initialCash }], costsPaid: 0, cooldowns: {}, startUsdMxn: usdMxn,
  }
}

export const equityOf = (p: Portfolio) => p.cash + p.positions.reduce((s, x) => s + x.valueMXN, 0)

/** Dinero disponible para una compra nueva, o la razón por la que no se puede. `reserved` es lo apartado para órdenes en espera. */
export function room(p: Portfolio, market: Market, symbol: string, reserved = 0): { budget: number } | { blocked: string } {
  const bucket: Bucket = bucketOf(market)
  const lim = spec.limits_mxn[bucket], k = p.scale
  if (p.positions.some((x) => x.symbol === symbol)) return { blocked: 'Ya está en la cartera.' }
  // Las compras de Fabian no le quitan lugares al bot.
  const same = p.positions.filter((x) => x.bucket === bucket && x.strategy !== 'manual')
  if (same.length >= lim.max_positions) return { blocked: `Ya tiene ${same.length} posiciones de este tipo, el máximo.` }
  if (lim.max_per_market && same.filter((x) => x.market === market).length >= lim.max_per_market)
    return { blocked: 'Ya tiene una acción de esta bolsa, el máximo.' }
  // Una compra hecha cuando el límite era mayor ocupa un lugar, no dos.
  const used = same.reduce((s, x) => s + Math.min(x.costMXN, lim.position * k), 0)
  const budget = Math.min(lim.position * k, lim.total * k - used, p.cash - reserved - spec.limits_mxn.cash_reserve * k)
  // Menos de media posición no vale la pena: la comisión pesaría demasiado.
  if (budget < (lim.position * k) / 2) return { blocked: 'No queda dinero suficiente para otra posición.' }
  return { budget }
}

let seq = 0
const newId = (now: number) => `${now.toString(36)}-${(seq++).toString(36)}`

export interface BuyOrder {
  symbol: string; name: string; market: Market; currency: string; strategy: StrategyId
  price: number; budgetMXN: number; reason: string; now: number; fx: Fx
  dex?: Position['dex']
}

/** Compra gastando como máximo `budgetMXN`, con comisiones e impuestos dentro del presupuesto. */
export function buy(p: Portfolio, o: BuyOrder): Trade {
  const r = rate(o.fx, o.currency)
  const liq = o.dex ? { usd: o.dex.liquidityUsd, orderUsd: o.budgetMXN / rate(o.fx, 'USD') } : undefined
  const price = fillPrice(o.market, 'compra', o.price, liq)
  if (!(price > 0) || !(o.budgetMXN > 0)) throw new Error(`Orden inválida de ${o.symbol}`)
  // Comisión depende del monto y el monto de la comisión: converge en pocas vueltas.
  let gross = o.budgetMXN
  for (let i = 0; i < 30; i++) gross = o.budgetMXN - orderCost(o.market, 'compra', gross, gross / r / price, o.fx)
  if (gross <= 0) throw new Error(`La comisión de ${o.symbol} supera el monto`)
  const qty = gross / r / price
  const cost = orderCost(o.market, 'compra', gross, qty, o.fx)
  const total = gross + cost
  if (total > p.cash + 1e-6) throw new Error('Efectivo insuficiente')
  p.cash -= total
  p.costsPaid += cost
  p.positions.push({
    id: newId(o.now), symbol: o.symbol, name: o.name, market: o.market, bucket: bucketOf(o.market), strategy: o.strategy,
    currency: o.currency, qty, entryPrice: price, openedAt: o.now, costMXN: total, peak: o.price, halfSold: false,
    lastPrice: o.price, lastPriceAt: o.now, valueMXN: qty * o.price * r, reason: o.reason, ...(o.dex ? { dex: o.dex } : {}),
  })
  const t: Trade = {
    id: newId(o.now), t: o.now, side: 'compra', symbol: o.symbol, name: o.name, market: o.market, strategy: o.strategy,
    currency: o.currency, qty, price, fx: r, grossMXN: gross, costsMXN: cost, reason: o.reason,
  }
  p.trades.push(t)
  return t
}

export function sell(
  p: Portfolio, pos: Position, o: { price: number; fraction?: number; reason: string; now: number; fx: Fx; cooldownMs: number },
): Trade {
  const f = o.fraction ?? 1
  const r = rate(o.fx, pos.currency)
  const qty = pos.qty * f
  const liq = pos.dex ? { usd: pos.dex.liquidityUsd, orderUsd: (qty * o.price * r) / rate(o.fx, 'USD') } : undefined
  const price = fillPrice(pos.market, 'venta', o.price, liq)
  const gross = qty * price * r
  const cost = Math.min(orderCost(pos.market, 'venta', gross, qty, o.fx), gross)
  const basis = pos.costMXN * f
  const pnl = gross - cost - basis
  p.cash += gross - cost
  p.costsPaid += cost
  if (f >= 1) {
    p.positions = p.positions.filter((x) => x !== pos)
    p.cooldowns[`${pos.symbol}:${pos.strategy}`] = o.now + o.cooldownMs
  } else {
    pos.qty -= qty
    pos.costMXN -= basis
    pos.halfSold = true
    pos.valueMXN = pos.qty * o.price * r
  }
  const t: Trade = {
    id: newId(o.now), t: o.now, side: 'venta', symbol: pos.symbol, name: pos.name, market: pos.market, strategy: pos.strategy,
    currency: pos.currency, qty, price, fx: r, grossMXN: gross, costsMXN: cost, pnlMXN: pnl, pnlPct: pnl / basis,
    heldMs: o.now - pos.openedAt, reason: o.reason,
  }
  p.trades.push(t)
  return t
}

/** Guarda todo de la última semana y un punto por hora de lo anterior. */
export function recordEquity(p: Portfolio, now: number) {
  p.equity.push({ t: now, v: Math.round(equityOf(p) * 100) / 100 })
  const cut = now - 7 * 86_400_000
  let lastHour = -1
  p.equity = p.equity.filter((e, i) => {
    if (i === 0 || e.t >= cut) return true
    const h = Math.floor(e.t / 3_600_000)
    if (h === lastHour) return false
    lastHour = h
    return true
  })
}
