import type { BotState, Instrument, OrderRequest, PendingOrder, Portfolio, Position, Snapshot, Trade } from '../shared/types.ts'
import { buy, rate, sell, type Fx } from './broker.ts'
import { isOpen } from './calendar.ts'
import { crypto, cryptoNames, memecoins, stocks } from './config.ts'
import type { Sources } from './engine.ts'

const DAY = 86_400_000
const FRESH_MS = 45 * 60_000
export const MIN_ORDER_MXN = 50
const MAX_PENDING = 10
/** Con menos que esto, una moneda casi no tiene con quién negociarse. */
const MIN_DEX_LIQUIDITY = 1000

export const dollar: Instrument = { symbol: 'USDTMXN', name: cryptoNames.USDTMXN, market: 'fx', currency: 'MXN' }
/** Lo que se puede comprar a mano sin buscarlo. Las monedas fuera de Binance se piden por su dirección. */
export const catalog: Instrument[] = [...crypto, dollar, ...memecoins, ...stocks]

/** Un problema que se le explica a la persona tal cual. */
export class OrderError extends Error {}

interface Live { inst: Instrument; price: number; tradable: boolean; dex?: NonNullable<Portfolio['positions'][number]['dex']> }

/** Precio de este momento. `fx` se actualiza con el dólar digital cuando la orden es de Binance. */
async function quote(symbol: string, fx: Fx, src: Sources, now: number): Promise<Live> {
  const inst = catalog.find((x) => x.symbol === symbol)
  if (inst && (inst.market === 'crypto' || inst.market === 'memecoins' || inst.market === 'fx')) {
    const t = await src.tickers([...new Set([symbol, 'USDTMXN'])])
    const price = t.get(symbol)?.price
    if (!price) throw new OrderError('Binance no dio el precio. Intenta en un minuto.')
    const usdt = t.get('USDTMXN')?.price
    if (usdt) fx.USDT = usdt
    return { inst, price, tradable: true }
  }
  if (inst) {
    // Con la bolsa cerrada no hace falta consultar: la orden espera.
    if (!isOpen(inst.market, now)) return { inst, price: 0, tradable: false }
    const c = await src.chart(symbol, '5d', inst.market)
    return { inst, price: c.price, tradable: now - c.priceAt < FRESH_MS }
  }
  const m = /^.{1,40}@([a-z0-9]{2,20}):([A-Za-z0-9]{20,80})$/.exec(symbol)
  if (!m) throw new OrderError('No conozco esa acción o moneda.')
  const d = (await src.dexPairs(m[1], [m[2]]))[0]
  if (!d || !(d.price > 0)) throw new OrderError('No encontré el precio de esa moneda.')
  if (d.liquidityUsd < MIN_DEX_LIQUIDITY) throw new OrderError('Casi no hay dinero en esa moneda; no se podría operar.')
  // El nombre sale de la fuente, no de quien pide la orden.
  return {
    inst: { symbol: `${d.symbol}@${d.chain}:${d.pair}`, name: d.symbol, market: 'dex', currency: 'USD' }, price: d.price, tradable: true,
    dex: { chain: d.chain, pair: d.pair, url: d.url, liquidityUsd: d.liquidityUsd },
  }
}

/** Tras vender algo de Fabian, el bot espera antes de volver a comprarlo con cualquiera de sus reglas. */
export function rest(p: Portfolio, pos: Position, now: number) {
  for (const s of ['impulso_mensual', 'tendencia', 'ruptura_volumen', 'salto_memecoin']) p.cooldowns[`${pos.symbol}:${s}`] = now + (pos.bucket === 'stocks' ? 7 : 3) * DAY
}

/** Dinero apartado para las compras que esperan a que abra su bolsa. */
export const reservedMXN = (state: Pick<BotState, 'pending'>) => (state.pending ?? []).reduce((s, x) => s + (x.amountMXN ?? 0), 0)

function buyNow(p: Portfolio, q: Live, amountMXN: number, orderId: string, fx: Fx, now: number, auto = false, reason = 'La pediste tú.'): Trade {
  if (amountMXN > p.cash + 0.005) throw new OrderError(`Solo tienes $${p.cash.toFixed(2)} en efectivo.`)
  let t: Trade
  try {
    t = buy(p, { ...q.inst, strategy: 'manual', price: q.price, budgetMXN: Math.min(amountMXN, p.cash), reason, now, fx, ...(q.dex ? { dex: q.dex } : {}) })
  } catch (e) { throw new OrderError(/comisión/.test(String(e)) ? 'La comisión se comería todo ese monto. Prueba con más dinero.' : 'No se pudo hacer la compra.') }
  t.orderId = orderId
  // Si ya tenías una compra tuya de lo mismo, se suman en una sola con el precio promedio.
  const added = p.positions.at(-1)!
  const mine = p.positions.find((x) => x !== added && x.symbol === added.symbol && x.strategy === 'manual')
  if (mine) {
    mine.entryPrice = (mine.entryPrice * mine.qty + added.entryPrice * added.qty) / (mine.qty + added.qty)
    mine.qty += added.qty; mine.costMXN += added.costMXN; mine.lastPrice = added.lastPrice; mine.lastPriceAt = now
    mine.peak = Math.max(mine.peak, added.peak); mine.valueMXN = mine.qty * added.lastPrice * rate(fx, mine.currency)
    if (added.dex) mine.dex = added.dex
    p.positions.pop()
  }
  if (auto) setPilot(mine ?? added, true, now)
  return t
}

function setPilot(pos: Position, on: boolean, now: number) {
  if (!on) delete pos.auto
  else pos.auto ??= { since: now, peak: pos.lastPrice }
}

function sellNow(p: Portfolio, positionId: string, fraction: number, price: number, orderId: string, fx: Fx, now: number, dex?: Live['dex'], reason = 'La pediste tú.'): Trade {
  const pos = p.positions.find((x) => x.id === positionId)
  if (!pos) throw new OrderError('Esa compra ya no está en la cartera.')
  if (dex && pos.dex) pos.dex.liquidityUsd = dex.liquidityUsd
  const half = pos.halfSold
  const t = sell(p, pos, { price, fraction, reason, now, fx, cooldownMs: 0 })
  // El bot espera antes de volver a comprar, con cualquier regla, lo que tú decidiste vender.
  if (fraction >= 1) rest(p, pos, now)
  pos.halfSold = half
  t.manual = true; t.orderId = orderId
  return t
}

export interface OrderDone {
  trade?: Trade; pending?: PendingOrder; canceled?: boolean
  /** La posición de Fabian que resultó de una compra o cuyo piloto automático cambió. */
  position?: Position
}

/** Revisa que lo recibido tenga la forma de una orden. */
export function parseOrder(x: any): OrderRequest {
  const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max
  if (text(x?.id, 64)) {
    if (x.side === 'compra' && text(x.symbol, 140) && Number.isFinite(x.amountMXN)) return { id: x.id, side: 'compra', symbol: x.symbol, amountMXN: Math.round(x.amountMXN * 100) / 100, ...(x.auto === true ? { auto: true } : {}) }
    if (x.side === 'venta' && text(x.positionId, 64) && x.fraction > 0 && x.fraction <= 1) return { id: x.id, side: 'venta', positionId: x.positionId, fraction: x.fraction }
    if (x.side === 'piloto' && text(x.positionId, 64) && typeof x.on === 'boolean') return { id: x.id, side: 'piloto', positionId: x.positionId, on: x.on }
    if (x.side === 'cancelar' && text(x.orderId, 64)) return { id: x.id, side: 'cancelar', orderId: x.orderId }
  }
  throw new OrderError('La orden no se entendió.')
}

/** Ejecuta una orden de Fabian en la cartera de 10,000, o la deja en espera si la bolsa está cerrada. */
export async function placeOrder(state: BotState, snap: Snapshot, o: OrderRequest, src: Sources, now = Date.now()): Promise<OrderDone> {
  const p = state.portfolios[0]
  const pending = (state.pending ??= [])
  // La misma orden enviada dos veces, por una mala conexión, solo cuenta una.
  const seen = p.trades.find((t) => t.orderId === o.id)
  const own = (symbol: string) => p.positions.find((x) => x.symbol === symbol && x.strategy === 'manual')
  if (seen) return { trade: seen, ...(seen.side === 'compra' ? { position: own(seen.symbol) } : {}) }
  const queued = pending.find((x) => x.id === o.id)
  if (queued) return { pending: queued }

  if (o.side === 'cancelar') {
    state.pending = pending.filter((x) => x.id !== o.orderId)
    return { canceled: true }
  }
  if (o.side === 'piloto') {
    const pos = p.positions.find((x) => x.id === o.positionId)
    if (!pos) throw new OrderError('Esa compra ya no está en la cartera.')
    if (pos.strategy !== 'manual') throw new OrderError('Esa la compró el bot; ya la vigila con sus reglas.')
    setPilot(pos, o.on, now)
    return { position: pos }
  }
  const fx = { ...snap.fx }
  if (o.side === 'compra') {
    if (o.amountMXN < MIN_ORDER_MXN) throw new OrderError(`El mínimo es de $${MIN_ORDER_MXN}.`)
    const reserved = reservedMXN(state)
    if (o.amountMXN > p.cash - reserved + 0.005) throw new OrderError(`Solo tienes $${Math.max(0, p.cash - reserved).toFixed(2)} ${reserved ? `libres. Hay $${reserved.toFixed(2)} apartados para tus órdenes en espera.` : 'en efectivo.'}`)
  }
  const pos = o.side === 'venta' ? p.positions.find((x) => x.id === o.positionId) : undefined
  if (o.side === 'venta' && !pos) throw new OrderError('Esa compra ya no está en la cartera.')
  const q = await quote(o.side === 'compra' ? o.symbol : pos!.symbol, fx, src, now).catch((e) => { throw e instanceof OrderError ? e : new OrderError('No llegó el precio. Intenta en un minuto.') })
  if (!q.tradable) {
    if (pending.length >= MAX_PENDING) throw new OrderError('Ya tienes 10 órdenes en espera.')
    if (pos && pending.some((x) => x.positionId === pos.id)) throw new OrderError('Ya hay una venta en espera de esa compra.')
    const wait: PendingOrder = {
      id: o.id, side: o.side, symbol: q.inst.symbol, name: q.inst.name, market: q.inst.market, createdAt: now,
      ...(o.side === 'compra' ? { amountMXN: o.amountMXN, ...(o.auto ? { auto: true } : {}) } : { positionId: o.positionId, fraction: o.fraction }),
    }
    pending.push(wait)
    return { pending: wait }
  }
  if (o.side === 'venta') return { trade: sellNow(p, pos!.id, o.fraction, q.price, o.id, fx, now, q.dex) }
  const trade = buyNow(p, q, o.amountMXN, o.id, fx, now, o.auto)
  return { trade, position: own(trade.symbol) }
}

/** Durante una revisión: ejecuta lo que esperaba a que abriera su bolsa. */
export function runPending(state: BotState, price: (symbol: string) => { price: number; tradable: boolean } | undefined, fx: Fx, now: number): { trades: Trade[]; notes: string[] } {
  const p = state.portfolios[0], trades: Trade[] = [], notes: string[] = []
  const reason = 'La pediste tú; esperaba a que abriera su bolsa.'
  state.pending = (state.pending ?? []).filter((o) => {
    const q = price(o.symbol)
    if (!q?.tradable) return true
    try {
      const inst = catalog.find((x) => x.symbol === o.symbol)
      if (o.side === 'venta') trades.push(sellNow(p, o.positionId!, o.fraction!, q.price, o.id, fx, now, undefined, reason))
      else if (inst) trades.push(buyNow(p, { inst, ...q }, o.amountMXN!, o.id, fx, now, o.auto, reason))
    } catch (e) { notes.push(`No se hizo tu orden de ${o.name}: ${e instanceof OrderError ? e.message : 'falló.'}`) }
    return false
  })
  return { trades, notes }
}

/** Encuentra una acción o moneda por nombre, para órdenes escritas. */
export function findByName(q: string): Instrument | undefined {
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  const t = norm(q)
  if (['dolar', 'dolares', 'usd', 'usdt'].includes(t)) return dollar
  const short = (x: Instrument) => norm(x.symbol).replace(/usdt$|\.(mx|l|ae)$/, '')
  return catalog.find((x) => norm(x.name) === t || short(x) === t || norm(x.symbol) === t) ?? (t.length >= 3 ? catalog.find((x) => norm(x.name).startsWith(t)) : undefined)
}

/** ¿La pidió Fabian? */
export const mine = (t: Trade) => t.manual === true || (t.side === 'compra' && t.strategy === 'manual')
