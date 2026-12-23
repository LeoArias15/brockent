const mxnFmt = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 })
export const TZ = 'America/Mexico_City'

export const money = (x: number) => `${x < 0 ? '−' : ''}$${mxnFmt.format(Math.abs(x))}`
export const money0 = (x: number) => `${x < 0 ? '−' : ''}$${whole.format(Math.abs(x))}`
export const signed = (x: number) => `${x < -0.004 ? '−' : x > 0.004 ? '+' : ''}$${mxnFmt.format(Math.abs(x))}`
export const pct = (x: number, d = 1) => {
  const v = Math.abs(x * 100).toFixed(d)
  return `${+v === 0 ? '' : x < 0 ? '−' : '+'}${v}%`
}
/** Precios de fracciones de centavo hasta miles, con cifras útiles. */
export function price(x: number, ccy: string) {
  const digits = x >= 1000 ? 0 : x >= 1 ? 2 : Math.min(10, 3 - Math.floor(Math.log10(Math.max(x, 1e-9))))
  return `${x.toLocaleString('es-MX', { minimumFractionDigits: x >= 1000 ? 0 : 2, maximumFractionDigits: digits })} ${ccy === 'USDT' ? 'USD' : ccy}`
}
export const clock = (t: number) => new Intl.DateTimeFormat('es-MX', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t)
export const dayTime = (t: number) => new Intl.DateTimeFormat('es-MX', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t)
export const monthYear = (t: number) => new Intl.DateTimeFormat('es-MX', { timeZone: TZ, month: 'short', year: 'numeric' }).format(t)
export function ago(t: number, now: number) {
  const m = Math.max(0, Math.floor((now - t) / 60_000))
  if (m < 1) return 'hace un momento'
  if (m < 60) return `hace ${m} min`
  const h = Math.floor(m / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.floor(h / 24)} días`
}
export const tone = (x: number) => (x > 0.00049 ? 'text-up' : x < -0.00049 ? 'text-down' : 'text-muted-foreground')
