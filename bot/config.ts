import raw from '../config/estrategias-v1.json' with { type: 'json' }
import type { Bucket, Instrument, Market } from '../shared/types.ts'

interface Cost {
  pct?: number; per_share?: number; min?: number; min_ccy?: string
  max_pct?: number; buy_tax_pct?: number; slippage: number
}
interface Limit { total: number; position: number; max_positions: number; max_per_market?: number }

export const spec = raw as unknown as {
  initial_cash: number
  universe: Record<string, any>
  costs: Record<string, Cost>
  limits_mxn: Record<Bucket, Limit> & { cash_reserve: number }
}

/** Costo supuesto para monedas fuera de Binance: comisión del intercambio más margen; el impacto se suma aparte. */
export const costs: Record<string, Cost> = { ...spec.costs, dex: { pct: 0.01, slippage: 0.01 } }

/** GBp se convierte a GBP al descargar los precios. */
const currencyOf: Record<string, string> = { MX: 'MXN', US: 'USD', UK: 'GBP', AE: 'AED' }

export const cryptoNames: Record<string, string> = {
  BTCUSDT: 'Bitcoin', ETHUSDT: 'Ethereum', SOLUSDT: 'Solana', XRPUSDT: 'XRP', BNBUSDT: 'BNB',
  DOGEUSDT: 'Dogecoin', SHIBUSDT: 'Shiba Inu', PEPEUSDT: 'Pepe', BONKUSDT: 'Bonk', WIFUSDT: 'dogwifhat',
  FLOKIUSDT: 'Floki', USDTMXN: 'Dólar digital / peso',
}

export const stocks: Instrument[] = ['MX', 'US', 'UK', 'AE'].flatMap((m) =>
  spec.universe[m].stocks.map((s: any) => ({ ...s, market: m as Market, currency: currencyOf[m] })))
export const crypto: Instrument[] = spec.universe.crypto.map((symbol: string) =>
  ({ symbol, name: cryptoNames[symbol] ?? symbol, market: 'crypto', currency: 'USDT' }))
export const memecoins: Instrument[] = spec.universe.memecoins.map((symbol: string) =>
  ({ symbol, name: cryptoNames[symbol] ?? symbol, market: 'memecoins', currency: 'USDT' }))

export const bucketOf = (m: Market): Bucket =>
  m === 'crypto' || m === 'fx' ? 'crypto' : m === 'memecoins' || m === 'dex' ? 'memecoins' : 'stocks'

/** Compras apagadas porque la regla no pasó las pruebas con el pasado. Las señales se siguen mostrando. */
export const stocksOff: string | null = 'La regla para acciones perdió dinero en las pruebas; se está mejorando.'
