/** Descarga con tiempo límite y reintentos. Los errores 4xx no se reintentan, salvo 429. */
export async function get(url: string, opts: { tries?: number; timeoutMs?: number } = {}): Promise<Response> {
  const tries = opts.tries ?? 3
  let last: unknown
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, 700 * 2 ** i))
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
        headers: { 'user-agent': 'Mozilla/5.0', accept: '*/*' },
      })
      if (res.ok) return res
      last = new Error(`${new URL(url).hostname} respondió ${res.status}`)
      if (res.status < 500 && res.status !== 429) break
    } catch (e) {
      last = e
    }
  }
  throw last
}
export const getJson = async (url: string, opts?: Parameters<typeof get>[1]): Promise<any> => (await get(url, opts)).json()

/** Ejecuta con pocas descargas a la vez y conserva el orden. */
export async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const out = new Array<PromiseSettledResult<R>>(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      try { out[i] = { status: 'fulfilled', value: await fn(items[i]) } } catch (reason) { out[i] = { status: 'rejected', reason } }
    }
  }))
  return out
}
