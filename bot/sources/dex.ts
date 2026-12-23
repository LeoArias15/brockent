import { getJson } from './http.ts'

/** Monedas fuera de Binance. Filtros del plan: 7 días de vida, 100,000 USD de liquidez y que se puedan vender. */
export const MIN_AGE_DAYS = 7
export const MIN_LIQUIDITY = 100_000

export interface DexPair {
  chain: string; pair: string; url: string; symbol: string; name: string; token: string
  price: number; liquidityUsd: number; volume24hUsd: number; change24h: number; ageDays: number
  buys24h: number; sells24h: number
}

export function parsePair(p: any, now = Date.now()): DexPair {
  return {
    chain: p.chainId, pair: p.pairAddress, url: p.url, symbol: p.baseToken?.symbol ?? '?', name: p.baseToken?.name ?? '?', token: p.baseToken?.address ?? '',
    price: +p.priceUsd || 0, liquidityUsd: p.liquidity?.usd ?? 0, volume24hUsd: p.volume?.h24 ?? 0, change24h: (p.priceChange?.h24 ?? 0) / 100,
    ageDays: p.pairCreatedAt ? (now - p.pairCreatedAt) / 86_400_000 : 0,
    buys24h: p.txns?.h24?.buys ?? 0, sells24h: p.txns?.h24?.sells ?? 0,
  }
}

export const passesFilters = (d: DexPair) =>
  d.price > 0 && d.ageDays >= MIN_AGE_DAYS && d.liquidityUsd >= MIN_LIQUIDITY &&
  // Si casi nadie logra vender, probablemente la moneda no lo permite.
  d.sells24h >= 50 && d.sells24h >= d.buys24h * 0.3

/** Monedas en tendencia según GeckoTerminal, con los datos de DEX Screener. */
export async function trending(): Promise<DexPair[]> {
  const nets: Record<string, string> = { eth: 'ethereum', solana: 'solana', base: 'base', bsc: 'bsc' }
  const pages = await Promise.allSettled([1, 2, 3].map((n) => getJson(`https://api.geckoterminal.com/api/v2/networks/trending_pools?page=${n}`)))
  const byChain = new Map<string, string[]>()
  for (const p of pages) if (p.status === 'fulfilled') for (const row of p.value.data ?? []) {
    const id: string = row.id
    const cut = id.indexOf('_')
    const chain = nets[id.slice(0, cut)]
    if (chain) byChain.set(chain, [...(byChain.get(chain) ?? []), id.slice(cut + 1)])
  }
  if (!byChain.size) throw new Error('GeckoTerminal no respondió')
  const res = await Promise.allSettled([...byChain].map(([c, ids]) => pairs(c, ids)))
  const seen = new Set<string>()
  const big = new Set(['SOL', 'WSOL', 'WETH', 'ETH', 'USDC', 'USDT', 'WBTC', 'CBBTC', 'WBNB', 'BNB', 'DAI', 'USD1', 'BTCB'])
  return res.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
    .filter((d) => !big.has(d.symbol.toUpperCase()))
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    .filter((d) => !seen.has(d.token) && seen.add(d.token))
}

export async function pairs(chain: string, ids: string[]): Promise<DexPair[]> {
  const out: DexPair[] = []
  for (let i = 0; i < ids.length; i += 30) {
    const r = await getJson(`https://api.dexscreener.com/latest/dex/pairs/${chain}/${ids.slice(i, i + 30).join(',')}`)
    out.push(...(r.pairs ?? []).map((p: any) => parsePair(p)))
  }
  return out
}

/**
 * Pares que coinciden con el nombre, primero donde de verdad se compra y se vende.
 * La liquidez sola no sirve: hay copias falsas que declaran millones y no tienen ni una venta.
 */
export async function search(q: string): Promise<DexPair[]> {
  const r = await getJson(`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`)
  return (r.pairs ?? []).map((p: any) => parsePair(p)).sort((a: DexPair, b: DexPair) => Math.min(b.buys24h, b.sells24h) - Math.min(a.buys24h, a.sells24h))
}

/** Volumen diario promedio de los 20 días anteriores, y cuántos días de historia hay. */
export async function dailyVolume(d: DexPair): Promise<{ avg: number; days: number }> {
  const net = d.chain === 'ethereum' ? 'eth' : d.chain
  const r = await getJson(`https://api.geckoterminal.com/api/v2/networks/${net}/pools/${d.pair}/ohlcv/day?limit=22`, { tries: 1 })
  const rows: number[][] = r.data?.attributes?.ohlcv_list ?? []
  const prev = rows.slice(1, 21)
  return { avg: prev.length ? prev.reduce((s, x) => s + x[5], 0) / prev.length : 0, days: rows.length }
}
