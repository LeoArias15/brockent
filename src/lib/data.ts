import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { BotState, Portfolio, Snapshot } from '../../shared/types.ts'

export const CLOUD = 'https://faktzcdnaqlymfouleef.supabase.co/functions/v1/bot'
/** `npm start` sirve la página y los datos en esta misma computadora. */
const URL_DATA = import.meta.env.VITE_DATA_URL ?? (location.port === '4780' ? '/api' : CLOUD)
const KEY = 'brockent:datos'

export interface BotData { state: BotState; snapshot: Snapshot }

const cached = (): BotData | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }

/** Últimos datos del bot. Si falla la conexión conserva lo anterior y lo avisa. */
export function useBot() {
  const [data, setData] = useState<BotData | null>(cached)
  const [failed, setFailed] = useState(false)
  /** Cambia con cada dato nuevo, para descartar respuestas viejas que lleguen tarde. */
  const version = useRef(0)
  const save = useCallback((next: BotData) => {
    version.current++; setData(next); setFailed(false)
    try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* sin espacio: no es grave */ }
  }, [])
  useEffect(() => {
    let alive = true
    const load = async () => {
      if (document.hidden) return
      const v = version.current
      try {
        const res = await fetch(URL_DATA, { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
        if (!res.ok) throw new Error(String(res.status))
        const next: BotData = await res.json()
        if (alive && v === version.current) save(next)
      } catch { if (alive) setFailed(true) }
    }
    void load()
    const id = setInterval(load, 45_000)
    document.addEventListener('visibilitychange', load)
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', load) }
  }, [save])
  return { data, failed, save }
}

export function useNow(ms = 20_000) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id) }, [ms])
  return now
}

/** Precios de Binance al segundo, directo en el navegador. Si no conecta, la página sigue con los del bot. */
export function useLivePrices(symbols: string[]) {
  const [prices, setPrices] = useState<Record<string, number>>({})
  const key = symbols.join('/')
  const buf = useRef<Record<string, number>>({})
  useEffect(() => {
    if (!key) return
    let ws: WebSocket | null = null, retry = 0, timer = 0, closed = false
    const open = () => {
      ws = new WebSocket(`wss://data-stream.binance.vision/stream?streams=${key.split('/').map((s) => `${s.toLowerCase()}@miniTicker`).join('/')}`)
      ws.onmessage = (e) => { retry = 0; try { const d = JSON.parse(e.data).data; buf.current[d.s] = +d.c } catch { /* mensaje ajeno */ } }
      ws.onclose = () => { if (!closed) timer = window.setTimeout(open, Math.min(60_000, 2000 * 2 ** retry++)) }
    }
    open()
    const flush = setInterval(() => { if (Object.keys(buf.current).length) { const b = buf.current; buf.current = {}; setPrices((p) => ({ ...p, ...b })) } }, 2000)
    return () => { closed = true; clearTimeout(timer); clearInterval(flush); ws?.close() }
  }, [key])
  return prices
}

export interface Wallet { p: Portfolio; value: number; gain: number; gainPct: number; day: number | null }

/** Cartera valuada con el precio más nuevo que haya. */
export function useWallet(data: BotData | null, live: Record<string, number>): Wallet | null {
  return useMemo(() => {
    if (!data) return null
    const src = data.state.portfolios[0]
    const p: Portfolio = {
      ...src, positions: src.positions.map((x) => {
        const px = x.dex ? undefined : live[x.symbol]
        return px ? { ...x, lastPrice: px, valueMXN: x.qty * px * (live.USDTMXN ?? data.snapshot.fx.USDT) } : x
      }),
    }
    const value = p.cash + p.positions.reduce((s, x) => s + x.valueMXN, 0)
    const from = [...p.equity].reverse().find((e) => e.t <= data.snapshot.updatedAt - 86_400_000)
    return { p, value, gain: value - p.initialCash, gainPct: value / p.initialCash - 1, day: from ? value - from.v : null }
  }, [data, live])
}
