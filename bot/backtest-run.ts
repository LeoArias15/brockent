import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { BacktestReport, BacktestResult, Bar, StrategyId } from '../shared/types.ts'
import { rulesFor, simulate, type FxAt, type Series } from './backtest.ts'
import { bucketOf, crypto, memecoins, spec, stocks } from './config.ts'
import { history } from './sources/binance.ts'
import { pool } from './sources/http.ts'
import { chart } from './sources/yahoo.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const cache = `${root}.cache/`
mkdirSync(cache, { recursive: true })
const now = Math.floor(Date.now() / 86_400_000) * 86_400_000
const YEAR = 365 * 86_400_000

async function cached(key: string, fn: () => Promise<Bar[]>): Promise<Bar[]> {
  const f = `${cache}${key.replace(/[^\w.-]/g, '_')}-${new Date(now).toISOString().slice(0, 10)}.json`
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'))
  const bars = await fn()
  writeFileSync(f, JSON.stringify(bars))
  return bars
}
const ok = <T,>(r: PromiseSettledResult<T>[]): T[] => r.map((x) => { if (x.status === 'rejected') throw x.reason; return x.value })

const stockSeries: Series[] = ok(await pool(stocks, 4, async (inst) => ({ inst, bars: await cached(inst.symbol, async () => (await chart(inst.symbol, '10y', inst.market)).bars) })))
const daily = ok(await pool(crypto.filter((x) => ['BTCUSDT', 'ETHUSDT'].includes(x.symbol)), 2, async (inst) =>
  ({ inst, bars: await cached(`${inst.symbol}-1d`, () => history(inst.symbol, '1d', Date.UTC(2017, 7, 1), now)) })))
const hourly = ok(await pool(crypto, 2, async (inst) => ({ inst, bars: await cached(`${inst.symbol}-1h`, () => history(inst.symbol, '1h', now - 5 * YEAR, now)) })))
const five = ok(await pool(memecoins, 2, async (inst) => ({ inst, bars: await cached(`${inst.symbol}-5m`, () => history(inst.symbol, '5m', now - 2 * YEAR, now)) })))
const [usd, gbp] = await Promise.all(['MXN=X', 'GBPMXN=X'].map((s) => cached(s, async () => (await chart(s, '10y')).bars)))

/** Último cierre anterior a t, para no usar un tipo de cambio que aún no existía. */
const before = (bars: Bar[], t: number) => {
  let lo = 0, hi = bars.length - 1
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m].t + 86_400_000 <= t) lo = m; else hi = m - 1 }
  return bars[lo].c
}
let fxDay = -1, fxVal: Record<string, number> = {}
const fxAt: FxAt = (t) => {
  const d = Math.floor(t / 86_400_000)
  if (d !== fxDay) { const u = before(usd, t); fxVal = { USD: u, USDT: u, AED: u / 3.6725, GBP: before(gbp, t) }; fxDay = d }
  return fxVal
}

function evaluate(id: string, strategy: StrategyId, label: string, universe: string, timeframe: string, series: Series[], notes: string[], active = true): BacktestResult {
  const rules = rulesFor(strategy, series)
  const start = Math.min(...series.map((s) => s.bars[0].t)), end = Math.max(...series.map((s) => s.bars.at(-1)!.t)) + 1
  // El primer año (o la historia mínima) solo alimenta los promedios.
  const warm = start + (strategy === 'tendencia' || strategy === 'impulso_mensual' ? 300 : 22) * 86_400_000
  const cut = end - (end - warm) * 0.3
  const run = (a: number, b: number, k: number) => simulate(series, rules, fxAt, a, b, k)
  const holdout = run(cut, end, 1)
  const runs = Array.from({ length: 12 }, (_, i) => run(cut + ((end - cut) * i) / 36, end, 1))
  const mid = (x: number[]) => { const s = [...x].sort((a, b) => a - b); return (s[5] + s[6]) / 2 }
  const ret = runs.map((x) => x.returnPct)
  const starts = {
    runs: 12, medianPct: mid(ret), minPct: Math.min(...ret), maxPct: Math.max(...ret), medianBenchmarkPct: mid(runs.map((x) => x.benchmarkPct)),
    beat: runs.filter((x) => x.returnPct > x.benchmarkPct).length,
  }
  const r: BacktestResult = {
    id, strategy, label, universe, timeframe, capitalMXN: spec.limits_mxn[bucketOf(series[0].inst.market)].total, notes,
    design: run(warm, cut, 1), holdout, holdoutX10: run(cut, end, 10), starts, passed: starts.medianPct > starts.medianBenchmarkPct && starts.medianPct > 0, active,
  }
  const f = (x: number) => `${(x * 100).toFixed(1)}%`
  for (const [n, s] of [['diseño', r.design], ['reserva', r.holdout], ['reserva x10', r.holdoutX10]] as const)
    console.log(`${id.padEnd(20)} ${n.padEnd(12)} ${new Date(s.from).toISOString().slice(0, 10)}..${new Date(s.to).toISOString().slice(0, 10)} bot ${f(s.returnPct)} mantener ${f(s.benchmarkPct)} caída ${f(s.maxDrawdownPct)}/${f(s.benchmarkDrawdownPct)} ops ${s.trades} aciertos ${s.winRatePct === null ? '-' : f(s.winRatePct)} costos ${s.costsMXN}`)
  console.log(`${id.padEnd(20)} 12 inicios   mediana ${f(starts.medianPct)} (de ${f(starts.minPct)} a ${f(starts.maxPct)}) mantener ${f(starts.medianBenchmarkPct)} superó ${starts.beat}/12`)
  return r
}

const survivors = 'Son empresas y monedas que hoy son grandes; las que quebraron no aparecen, y eso favorece a comprar y mantener.'
const report: BacktestReport = {
  version: 1, ranAt: Date.now(),
  results: [
    evaluate('impulso-acciones', 'impulso_mensual', 'Impulso mensual', '40 acciones de cuatro bolsas', 'una vez al mes', stockSeries, [
      survivors, 'No incluye dividendos.', 'Se eligió entre 12 variantes usando solo los años anteriores; el periodo reservado ya se había visto una vez con la regla descartada.',
    ]),
    evaluate('tendencia-acciones', 'tendencia', 'Tendencia diaria', '40 acciones de cuatro bolsas', 'diaria', stockSeries, [survivors, 'No incluye dividendos.'], false),
    evaluate('tendencia-cripto', 'tendencia', 'Tendencia', 'Bitcoin y Ethereum', 'diaria', daily, []),
    evaluate('ruptura', 'ruptura_volumen', 'Ruptura con volumen', '5 criptomonedas grandes', 'cada hora', hourly, [survivors]),
    evaluate('memecoins', 'salto_memecoin', 'Salto de memecoin', '6 memecoins de Binance', 'cada 5 minutos', five, [survivors, 'No hay historia de la diferencia entre compra y venta; se supuso normal.', 'No cubre las monedas fuera de Binance.']),
  ],
}
mkdirSync(`${root}data`, { recursive: true })
writeFileSync(`${root}data/backtest.json`, JSON.stringify(report))
