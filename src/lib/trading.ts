import { useSyncExternalStore } from 'react'
import type { OrderRequest, PendingOrder, Position, Trade } from '../../shared/types.ts'
import { CLOUD, type BotData } from '@/lib/data'

const KEY = 'brockent:permiso'
const listeners = new Set<() => void>()
const read = () => { try { return localStorage.getItem(KEY) } catch { return null } }
const write = (token: string | null) => {
  try { if (token) localStorage.setItem(KEY, token); else localStorage.removeItem(KEY) } catch { /* sin almacenamiento no hay permiso que guardar */ }
  listeners.forEach((f) => f())
}

/** ¿Este teléfono puede operar? */
export const useLinked = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => !!read())

async function post(path: string, body: unknown): Promise<any> {
  let res: Response
  try {
    res = await fetch(`${CLOUD}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-brockent-device': read() ?? '' }, body: JSON.stringify(body), signal: AbortSignal.timeout(75_000) })
  } catch { throw new Error('Se cortó la conexión. Vuelve a tocar el botón: la orden no se hará dos veces.') }
  const out = await res.json().catch(() => ({}))
  if (res.status === 401) write(null)
  if (!res.ok) throw new Error(out.error ?? 'Algo falló. Intenta de nuevo en un minuto.')
  return out
}

export const link = async (code: string) => write((await post('link', { code })).token)

export interface OrderResult { trade?: Trade; pending?: PendingOrder; position?: Position; data: BotData }
type Draft = OrderRequest extends infer O ? (O extends { id: string } ? Omit<O, 'id'> : never) : never

export async function order(id: string, o: Draft): Promise<OrderResult> {
  const { state, snapshot, trade, pending, position } = await post('order', { ...o, id })
  return { trade, pending, position, data: { state, snapshot } }
}
