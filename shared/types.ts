export type Market = 'MX' | 'US' | 'UK' | 'AE' | 'crypto' | 'memecoins' | 'dex' | 'fx'
export type Bucket = 'stocks' | 'crypto' | 'memecoins'
export type StrategyId = 'impulso_mensual' | 'tendencia' | 'ruptura_volumen' | 'salto_memecoin' | 'manual'

/** Vela. `t` es la apertura en ms; `v` es volumen en moneda de cotización cuando la fuente lo da. */
export interface Bar { t: number; o: number; h: number; l: number; c: number; v: number }

export interface Instrument {
  symbol: string
  name: string
  market: Market
  currency: string
  sector?: string
}

export interface Position {
  id: string
  symbol: string
  name: string
  market: Market
  bucket: Bucket
  strategy: StrategyId
  currency: string
  qty: number
  entryPrice: number
  openedAt: number
  /** Costo pendiente de recuperar en MXN, comisiones e impuestos incluidos. */
  costMXN: number
  /** Mayor precio de cierre visto desde la entrada, en moneda local. */
  peak: number
  halfSold: boolean
  lastPrice: number
  lastPriceAt: number
  /** Valor de mercado en MXN, sin descontar la comisión de salida. */
  valueMXN: number
  reason: string
  /** Piloto automático de una compra de Fabian: desde cuándo, y el precio más alto desde entonces. */
  auto?: { since: number; peak: number }
  /** Solo para monedas fuera de Binance. */
  dex?: { chain: string; pair: string; url: string; liquidityUsd: number }
}

export interface Trade {
  id: string
  t: number
  side: 'compra' | 'venta'
  symbol: string
  name: string
  market: Market
  strategy: StrategyId
  currency: string
  qty: number
  price: number
  fx: number
  grossMXN: number
  costsMXN: number
  /** Solo en ventas: resultado neto después de todos los costos. */
  pnlMXN?: number
  pnlPct?: number
  heldMs?: number
  reason: string
  /** Venta pedida por Fabian de algo que compró el bot. Sus compras llevan strategy 'manual'. */
  manual?: boolean
  /** Orden de la que salió, para no repetirla. */
  orderId?: string
}

export type OrderRequest =
  | { id: string; side: 'compra'; symbol: string; amountMXN: number; auto?: boolean }
  | { id: string; side: 'venta'; positionId: string; fraction: number }
  | { id: string; side: 'cancelar'; orderId: string }
  /** Enciende o apaga el piloto automático de una compra de Fabian. */
  | { id: string; side: 'piloto'; positionId: string; on: boolean }

/** Orden manual que espera a que abra su bolsa. */
export interface PendingOrder {
  id: string; side: 'compra' | 'venta'; symbol: string; name: string; market: Market; createdAt: number
  amountMXN?: number; positionId?: string; fraction?: number; auto?: boolean
}

export interface Portfolio {
  id: string
  name: string
  scale: number
  initialCash: number
  cash: number
  createdAt: number
  positions: Position[]
  trades: Trade[]
  equity: { t: number; v: number }[]
  costsPaid: number
  /** símbolo:estrategia -> ms hasta el que no se vuelve a comprar. */
  cooldowns: Record<string, number>
  /** Lo que habría valido comprar y mantener dólares, para comparar. */
  startUsdMxn: number
}

export interface Check { label: string; ok: boolean; detail: string }

export interface Signal {
  strategy: StrategyId
  /** true cuando la regla de entrada se cumple con velas cerradas. */
  enter: boolean
  score: number
  reason: string
  checks: Check[]
}

export interface WatchItem extends Instrument {
  price: number
  priceAt: number
  priceMXN: number
  change1d: number | null
  open: boolean
  /** Última vez que se descargaron sus precios. */
  checkedAt: number
  spark: number[]
  /** El promedio que decide su venta: 200 días en acciones, 50 en Bitcoin y Ethereum. null si le falta historia. */
  average?: number | null
  signals: Signal[]
  /** Por qué no se compró aunque la señal estuviera activa. */
  blocked?: string
  dex?: { chain: string; pair: string; url: string; liquidityUsd: number; ageDays: number; volume24hUsd: number }
}

export interface NewsItem { id: string; t: number; title: string; url: string; source: string; symbols: string[]; alert: boolean }

export interface MarketStatus { market: Market; name: string; open: boolean; nextChange: number | null; hours: string }

export interface BotState {
  version: 1
  portfolios: Portfolio[]
  /** Pausa las compras nuevas; las ventas siguen para no dejar posiciones sin vigilar. */
  paused: boolean
  /** Último día (CDMX) en que se envió el resumen por Telegram. */
  lastSummary: string
  pending?: PendingOrder[]
}

export interface Snapshot {
  version: 1
  updatedAt: number
  startedAt: number
  ticks: number
  fx: Record<string, number>
  markets: MarketStatus[]
  watch: WatchItem[]
  news: NewsItem[]
  /** Fallas de la última revisión, en palabras para la página. */
  errors: string[]
  paused: boolean
  log: { t: number; text: string; kind: 'compra' | 'venta' | 'info' | 'error' }[]
}

export interface BacktestSegment {
  from: number
  to: number
  returnPct: number
  benchmarkPct: number
  maxDrawdownPct: number
  benchmarkDrawdownPct: number
  trades: number
  winRatePct: number | null
  costsMXN: number
  finalMXN: number
  curve: { t: number; s: number; b: number }[]
}

export interface BacktestResult {
  id: string
  strategy: StrategyId
  label: string
  universe: string
  timeframe: string
  capitalMXN: number
  design: BacktestSegment
  holdout: BacktestSegment
  holdoutX10: BacktestSegment
  /** El periodo reservado, empezando en 12 fechas distintas: mide cuánto fue suerte del día en que arrancó. */
  starts: { runs: number; medianPct: number; minPct: number; maxPct: number; medianBenchmarkPct: number; beat: number }
  /** Ganó dinero y además superó a comprar y mantener, según la mediana de las 12 fechas de inicio. */
  passed: boolean
  /** false: se probó y se descartó. */
  active: boolean
  notes: string[]
}

export interface BacktestReport { version: 1; ranAt: number; results: BacktestResult[] }
