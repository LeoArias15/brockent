import type { Bar, BotState, Instrument, Market, NewsItem, Portfolio, Signal, Snapshot, Trade, WatchItem } from '../shared/types.ts'
import { buy, equityOf, newPortfolio, rate, recordEquity, room, sell, type Fx } from './broker.ts'
import { dailyBarClosed, isOpen, marketStatuses } from './calendar.ts'
import { crypto, cryptoNames, memecoins, spec, stocks } from './config.ts'
import { pilotKind, pilotTrail } from './autopilot.ts'
import { reservedMXN, rest, runPending } from './orders.ts'
import type { Ticker } from './sources/binance.ts'
import type { DexPair } from './sources/dex.ts'
import type { YahooChart } from './sources/yahoo.ts'
import {
  BREAKOUT_COOLDOWN_MS, BREAKOUT_MIN_BARS, MEME_COOLDOWN_MS, MOMENTUM_COOLDOWN_MS, breakoutEnter, breakoutExit, breakoutInd, breakoutSignal, lastMonthCheck, memeExit, memeSignal,
  momentumExit, momentumSignal, trendExit, trendInd, trendSignal,
} from './strategies.ts'

const DAY = 86_400_000
const FRESH_MS = 45 * 60_000
/** Por debajo de esto una moneda fuera de Binance se vende: ya casi no hay con quién negociar. */
const DEX_EXIT_LIQUIDITY = 30_000

/** Todo lo que viene de internet entra por aquí, para poder probar el bot sin red. */
export interface Sources {
  chart(symbol: string, range: string, market?: Market): Promise<YahooChart>
  closedBars(symbol: string, interval: '5m' | '1h' | '1d', limit: number, now: number): Promise<Bar[]>
  tickers(symbols: string[]): Promise<Map<string, Ticker>>
  trending(): Promise<DexPair[]>
  passesFilters(d: DexPair): boolean
  dexPairs(chain: string, ids: string[]): Promise<DexPair[]>
  dailyVolume(d: DexPair): Promise<{ avg: number; days: number }>
  news(now: number): Promise<NewsItem[]>
  pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<PromiseSettledResult<R>[]>
}

interface Quote {
  item: WatchItem
  /** Se puede operar ahora mismo con este precio. */
  tradable: boolean
  daily?: Bar[]
  hourly?: Bar[]
  /** Cierres recientes para seguir el punto más alto de las memecoins. */
  recent?: Bar[]
  splits?: { t: number; ratio: number }[]
}

export interface TickResult { state: BotState; snapshot: Snapshot; trades: { portfolio: string; trade: Trade }[]; notes: string[] }

const spark = (bars: Bar[], n = 60) => bars.slice(-n).map((b) => +b.c.toPrecision(6))
/** Último promedio de cierres, o null si falta historia. */
const lastAverage = (v: number[]) => (Number.isFinite(v.at(-1)) ? v.at(-1)! : null)
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

export async function tick(prevState: BotState | null, prev: Snapshot | null, src: Sources, now = Date.now()): Promise<TickResult> {
  const errors: string[] = []
  const lastTick = prev?.updatedAt ?? 0

  // 1. Tipos de cambio y precios de Binance
  const allCrypto = [...crypto, ...memecoins]
  const [usd, gbp, tick24, headlines, dexList] = await Promise.allSettled([
    src.chart('MXN=X', '1mo'), src.chart('GBPMXN=X', '5d'),
    src.tickers([...allCrypto.map((x) => x.symbol), 'USDTMXN']), src.news(now), src.trending(),
  ])
  const fx: Fx = { ...(prev?.fx ?? {}) }
  if (usd.status === 'fulfilled') { fx.USD = usd.value.price; fx.AED = usd.value.price / 3.6725 } else errors.push('No llegó el tipo de cambio del dólar; se usa el anterior.')
  if (gbp.status === 'fulfilled') fx.GBP = gbp.value.price; else errors.push('No llegó el tipo de cambio de la libra; se usa el anterior.')
  const t24 = tick24.status === 'fulfilled' ? tick24.value : new Map<string, Ticker>()
  if (t24.get('USDTMXN')) fx.USDT = t24.get('USDTMXN')!.price
  else if (!fx.USDT && fx.USD) fx.USDT = fx.USD
  if (!t24.size) errors.push('Binance no respondió; no se operan criptomonedas en esta revisión.')
  if (!fx.USD || !fx.USDT) throw new Error('Sin tipo de cambio del dólar no se puede valuar la cartera.')
  const news = headlines.status === 'fulfilled' ? headlines.value : (prev?.news ?? [])
  const alertFor = (s: string) => news.find((n) => n.alert && n.symbols.includes(s) && now - n.t < DAY)

  const quotes = new Map<string, Quote>()
  const prevItem = new Map((prev?.watch ?? []).map((w) => [w.symbol, w]))
  const put = (inst: Instrument, x: Partial<WatchItem> & { price: number; priceAt: number; signals: Signal[] }, extra: Omit<Quote, 'item'>) => {
    const { symbol, name, market, currency, sector } = inst
    quotes.set(symbol, {
      ...extra,
      item: {
        symbol, name, market, currency, ...(sector ? { sector } : {}), priceMXN: x.price * (fx[currency] ?? (currency === 'MXN' ? 1 : 0)),
        change1d: null, open: isOpen(market, now), checkedAt: now, spark: [], ...x,
      },
    })
  }

  // 2. Acciones: solo se descargan si su bolsa está abierta o acaba de cerrar
  const need = stocks.filter((s) => {
    const p = prevItem.get(s.symbol)
    return !p || p.average === undefined || !p.signals.some((g) => g.strategy === 'impulso_mensual') || isOpen(s.market, now) || isOpen(s.market, p.checkedAt) || isOpen(s.market, p.checkedAt - 25 * 60_000) || now - p.checkedAt > 4 * DAY
  })
  const charts = await src.pool(need, 4, (s) => src.chart(s.symbol, '2y', s.market))
  const failed: string[] = []
  need.forEach((s, i) => {
    const r = charts[i]
    if (r.status === 'rejected') { failed.push(s.name); return }
    const c = r.value
    const daily = c.bars.filter((b) => dailyBarClosed(s.market, b.t, now))
    const base = daily.length && c.bars.length > daily.length ? daily.at(-1)!.c : daily.at(-2)?.c
    put(s, {
      price: c.price, priceAt: c.priceAt, change1d: base ? c.price / base - 1 : null, spark: spark(daily), average: lastAverage(trendInd(daily).sma200), signals: [momentumSignal(daily)],
    }, { tradable: isOpen(s.market, now) && now - c.priceAt < FRESH_MS, daily, splits: c.splits })
  })
  if (failed.length) errors.push(`Sin precio nuevo de ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ` y ${failed.length - 3} más` : ''}.`)
  for (const s of stocks) if (!quotes.has(s.symbol)) {
    const p = prevItem.get(s.symbol)
    if (p) quotes.set(s.symbol, { item: { ...p, blocked: undefined, open: isOpen(s.market, now), priceMXN: p.price * rate(fx, s.currency) }, tradable: false })
  }

  // 3. Criptomonedas y memecoins de Binance
  const cryptoRes = await src.pool(allCrypto, 5, async (inst) => {
    const t = t24.get(inst.symbol)
    if (!t) throw new Error('sin precio')
    if (inst.market === 'crypto') {
      const trendToo = inst.symbol === 'BTCUSDT' || inst.symbol === 'ETHUSDT'
      const [hourly, daily] = await Promise.all([
        src.closedBars(inst.symbol, '1h', 700, now),
        src.closedBars(inst.symbol, '1d', 400, now),
      ])
      const signals = [...(trendToo ? [trendSignal(daily)] : []), lateBreakout(hourly, lastTick, t.price)]
      put(inst, { price: t.price, priceAt: t.at, change1d: t.change24h, spark: spark(daily), ...(trendToo ? { average: lastAverage(trendInd(daily).sma50) } : {}), signals }, { tradable: true, hourly, daily: trendToo ? daily : undefined })
    } else {
      const [daily, recent] = await Promise.all([src.closedBars(inst.symbol, '1d', 60, now), src.closedBars(inst.symbol, '5m', 900, now)])
      const prior = daily.slice(-21, -1)
      const signal = memeSignal({
        change24h: t.change24h, volume24h: t.volume24h, spread: t.bid > 0 ? t.ask / t.bid - 1 : 1, historyDays: daily.length,
        avgDailyVolume20d: prior.reduce((s, b) => s + b.v, 0) / Math.max(prior.length, 1),
      })
      put(inst, { price: t.price, priceAt: t.at, change1d: t.change24h, spark: spark(daily), signals: [signal] }, { tradable: true, recent })
    }
  })
  cryptoRes.forEach((r, i) => {
    const p = prevItem.get(allCrypto[i].symbol)
    if (r.status === 'rejected' && p) quotes.set(p.symbol, { item: { ...p, blocked: undefined }, tradable: false })
  })
  const mxn = t24.get('USDTMXN')
  if (mxn) {
    const daily = await src.closedBars('USDTMXN', '1d', 60, now).catch(() => [] as Bar[])
    put({ symbol: 'USDTMXN', name: cryptoNames.USDTMXN, market: 'fx', currency: 'MXN' }, { price: mxn.price, priceAt: mxn.at, change1d: mxn.change24h, spark: spark(daily), signals: [] }, { tradable: true })
  }

  // 4. Memecoins poco conocidas, fuera de Binance
  const state: BotState = structuredClone(prevState) ?? {
    version: 1, paused: false, lastSummary: '',
    portfolios: [newPortfolio('principal', 'Cartera de 10,000', 1, now, fx.USD), newPortfolio('x10', 'Misma estrategia con 100,000', 10, now, fx.USD)],
  }
  if (dexList.status === 'rejected') errors.push('No se pudo revisar la lista de monedas nuevas.')
  const candidates = dexList.status === 'fulfilled' ? dexList.value.filter(src.passesFilters).slice(0, 12) : []
  const held = new Map<string, NonNullable<Portfolio['positions'][number]['dex']>>()
  for (const p of state.portfolios) for (const x of p.positions) if (x.dex) held.set(`${x.dex.chain}:${x.dex.pair}`, x.dex)
  const heldPairs = await src.pool([...held.values()], 4, async (d) => (await src.dexPairs(d.chain, [d.pair]))[0])
  const dexAll = new Map<string, DexPair>()
  for (const d of candidates) dexAll.set(`${d.chain}:${d.pair}`, d)
  for (const r of heldPairs) if (r.status === 'fulfilled' && r.value) dexAll.set(`${r.value.chain}:${r.value.pair}`, r.value)
  for (const [key, d] of dexAll) {
    // El volumen histórico tiene un límite de consultas: solo se pide si el resto ya se cumple.
    const moving = d.change24h >= 0.2 && d.change24h <= 0.6
    const vol = moving ? await src.dailyVolume(d).catch(() => null) : null
    const signal = memeSignal({
      change24h: d.change24h, volume24h: d.volume24hUsd, spread: 0, avgDailyVolume20d: vol?.avg ?? 0, historyDays: vol ? Math.max(vol.days, Math.min(d.ageDays, 21)) : d.ageDays,
    })
    if (!vol) signal.checks = signal.checks.map((c) => (c.label.startsWith('Volumen') ? { ...c, ok: false, detail: moving ? 'sin dato' : 'se revisa si el precio sube' } : c))
    signal.checks = signal.checks.filter((c) => !c.label.startsWith('Diferencia'))
    put({ symbol: `${d.symbol}@${key}`, name: d.symbol, market: 'dex', currency: 'USD' }, {
      price: d.price, priceAt: now, change1d: d.change24h, signals: [signal],
      dex: { chain: d.chain, pair: d.pair, url: d.url, liquidityUsd: d.liquidityUsd, ageDays: d.ageDays, volume24hUsd: d.volume24hUsd },
    }, { tradable: d.price > 0 })
  }

  // 5. Operar cada cartera: primero ventas, luego compras. Nunca pide permiso.
  const done: TickResult['trades'] = []
  const notes: string[] = []
  for (const p of state.portfolios) {
    const trade = (t: Trade) => done.push({ portfolio: p.id, trade: t })
    for (const pos of [...p.positions]) {
      const q = quotes.get(pos.symbol)
      if (!q) continue
      for (const s of q.splits ?? []) if (s.t > pos.openedAt && s.t > pos.lastPriceAt && s.t <= now && s.ratio > 0) {
        pos.qty *= s.ratio; pos.entryPrice /= s.ratio; pos.peak /= s.ratio
        if (pos.auto) pos.auto.peak /= s.ratio
      }
      const price = q.item.price
      pos.lastPrice = price; pos.lastPriceAt = q.item.priceAt
      pos.valueMXN = pos.qty * price * rate(fx, pos.currency)
      if (pos.dex && q.item.dex) pos.dex.liquidityUsd = q.item.dex.liquidityUsd
      if (!q.tradable) continue
      const exit = (reason: string, cooldownMs: number, fraction?: number) => trade(sell(p, pos, { price, reason, now, fx, cooldownMs, fraction }))
      if (pos.strategy === 'impulso_mensual' && q.daily?.length) {
        pos.peak = Math.max(pos.peak, price)
        const i = lastMonthCheck(q.daily)
        if (i > 0 && q.daily[i].t > pos.openedAt && momentumExit(q.daily, trendInd(q.daily), i)) exit('En la revisión mensual quedó debajo de su promedio de 200 días.', MOMENTUM_COOLDOWN_MS)
      } else if (pos.strategy === 'tendencia' && q.daily?.length) {
        const i = q.daily.length - 1
        pos.peak = Math.max(pos.peak, price)
        if (trendExit(q.daily, trendInd(q.daily), i)) exit('Cerró debajo de su promedio de 50 días: la tendencia se rompió.', 5 * DAY)
      } else if (pos.strategy === 'ruptura_volumen' && q.hourly) {
        let out = false
        for (const b of q.hourly) if (b.t >= pos.openedAt) {
          pos.peak = Math.max(pos.peak, b.c)
          if (breakoutExit(b.c, pos.peak)) out = true
        }
        if (out) exit('Cayó 10% desde su punto más alto.', BREAKOUT_COOLDOWN_MS)
      } else if (pos.strategy === 'manual') {
        pos.peak = Math.max(pos.peak, price)
        if (!pos.auto) continue
        const auto = pos.auto, kind = pilotKind(pos.market)
        // Piloto automático: mismas reglas que las compras del bot, contando desde que se activó.
        const out = (reason: string, fraction?: number) => { exit(`Piloto automático: ${reason}`, 0, fraction); if (!fraction) rest(p, pos, now) }
        if (kind === 'promedio') {
          const i = q.daily?.length ? lastMonthCheck(q.daily) : -1
          if (i > 0 && q.daily![i].t > auto.since && momentumExit(q.daily!, trendInd(q.daily!), i)) out('en la revisión mensual quedó debajo de su promedio de 200 días.')
          continue
        }
        const seen = (kind === 'memecoin' ? q.recent : q.hourly)?.filter((b) => b.t >= auto.since).map((b) => b.c) ?? []
        if (kind === 'caida') {
          const trail = pilotTrail(pos.market)
          let fell = false
          for (const c of q.hourly ? seen : [price]) { auto.peak = Math.max(auto.peak, c); if (c <= trail * auto.peak) fell = true }
          if (fell) out(`cayó ${Math.round((1 - trail) * 100)}% desde su punto más alto.`)
          continue
        }
        auto.peak = Math.max(auto.peak, price, ...seen)
        if (pos.dex && pos.dex.liquidityUsd < DEX_EXIT_LIQUIDITY) { out('se quedó casi sin liquidez.'); continue }
        const e = memeExit({ price, entry: pos.entryPrice, peak: auto.peak, heldMs: now - auto.since, halfSold: pos.halfSold })
        if (e) out(e.reason.charAt(0).toLowerCase() + e.reason.slice(1), e.part === 'mitad' ? 0.5 : undefined)
      } else if (pos.strategy === 'salto_memecoin') {
        for (const b of q.recent ?? []) if (b.t >= pos.openedAt) pos.peak = Math.max(pos.peak, b.c)
        pos.peak = Math.max(pos.peak, price)
        if (pos.dex && pos.dex.liquidityUsd < DEX_EXIT_LIQUIDITY) { exit('Se quedó casi sin liquidez.', MEME_COOLDOWN_MS); continue }
        const e = memeExit({ price, entry: pos.entryPrice, peak: pos.peak, heldMs: now - pos.openedAt, halfSold: pos.halfSold })
        if (e) exit(e.reason, MEME_COOLDOWN_MS, e.part === 'mitad' ? 0.5 : undefined)
      }
    }

    if (p === state.portfolios[0]) {
      const r = runPending(state, (s) => { const q = quotes.get(s); return q && { price: q.item.price, tradable: q.tradable } }, fx, now)
      r.trades.forEach(trade); notes.push(...r.notes)
    }

    const active = [...quotes.values()].flatMap((q) => q.item.signals.filter((s) => s.enter).map((s) => ({ q, s })))
      .sort((a, b) => b.s.score - a.s.score)
    for (const { q, s } of active) {
      const it = q.item
      const main = p.id === 'principal'
      const block = (why: string) => { if (main) it.blocked = why }
      const already = p.positions.some((x) => x.symbol === it.symbol)
      if (already) continue
      if (!q.tradable) { block(it.open ? 'Espera un precio nuevo.' : 'Espera a que abra su bolsa.'); continue }
      if (state.paused) { block('Las compras están en pausa.'); continue }
      if ((p.cooldowns[`${it.symbol}:${s.strategy}`] ?? 0) > now) { block('La vendió hace poco; espera antes de volver a comprar.'); continue }
      const bad = alertFor(it.symbol)
      if (bad) { block(`Frenada por una noticia de ${bad.source}.`); continue }
      const r = room(p, it.market, it.symbol, p === state.portfolios[0] ? reservedMXN(state) : 0)
      if ('blocked' in r) { block(r.blocked); continue }
      try {
        trade(buy(p, {
          symbol: it.symbol, name: it.name, market: it.market, currency: it.currency, strategy: s.strategy, price: it.price, budgetMXN: r.budget, reason: s.reason, now, fx,
          ...(it.dex ? { dex: { chain: it.dex.chain, pair: it.dex.pair, url: it.dex.url, liquidityUsd: it.dex.liquidityUsd } } : {}),
        }))
        if (main) it.blocked = undefined
      } catch (e) { errors.push(`${it.name}: ${msg(e)}`) }
    }
    for (const [k, until] of Object.entries(p.cooldowns)) if (until < now) delete p.cooldowns[k]
    recordEquity(p, now)
  }

  const main = done.filter((d) => d.portfolio === 'principal').map(({ trade: t }) => ({
    t: now, kind: t.side, text: `${t.side === 'compra' ? 'Compró' : 'Vendió'} ${t.name}. ${t.reason}`,
  }))
  const snapshot: Snapshot = {
    version: 1, updatedAt: now, startedAt: prev?.startedAt ?? now, ticks: (prev?.ticks ?? 0) + 1, fx, markets: marketStatuses(now),
    watch: [...quotes.values()].map((q) => q.item), news, errors, paused: state.paused, log: [...main, ...(prev?.log ?? [])].slice(0, 50),
  }
  return { state, snapshot, trades: done, notes }
}

/** Si una hora anterior rompió su máximo y el bot no estaba revisando, la señal sigue valiendo hasta 3 horas. */
export function lateBreakout(bars: Bar[], lastTick: number, price: number): Signal {
  const sig = breakoutSignal(bars)
  if (sig.enter || bars.length < BREAKOUT_MIN_BARS) return sig
  const ind = breakoutInd(bars)
  for (let i = bars.length - 2; i >= Math.max(bars.length - 3, BREAKOUT_MIN_BARS - 1); i--) {
    const closedAt = bars[i].t + 3_600_000
    if (closedAt > lastTick && breakoutEnter(bars, ind, i) && price >= bars[i].c * 0.98) return breakoutSignal(bars.slice(0, i + 1))
  }
  return sig
}

export const totalReturn = (p: Portfolio) => equityOf(p) / p.initialCash - 1
export const limits = spec.limits_mxn
