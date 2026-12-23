import type { Sources } from '../engine.ts'
import * as binance from './binance.ts'
import * as dex from './dex.ts'
import { pool } from './http.ts'
import { news } from './news.ts'
import { chart } from './yahoo.ts'

export const sources: Sources = {
  chart, closedBars: binance.closedBars, tickers: binance.tickers, trending: dex.trending, passesFilters: dex.passesFilters,
  dexPairs: dex.pairs, dailyVolume: dex.dailyVolume, news, pool,
}
