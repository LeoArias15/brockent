import type { Market, MarketStatus } from '../shared/types.ts'

interface Session { name: string; tz: string; open: [number, number]; close: [number, number] }

/** La bolsa mexicana sigue el horario de Nueva York todo el año, por eso usa su zona. */
export const sessions: Partial<Record<Market, Session>> = {
  AE: { name: 'Dubái', tz: 'Asia/Dubai', open: [10, 0], close: [15, 0] },
  UK: { name: 'Londres', tz: 'Europe/London', open: [8, 0], close: [16, 30] },
  US: { name: 'Estados Unidos', tz: 'America/New_York', open: [9, 30], close: [16, 0] },
  MX: { name: 'México', tz: 'America/New_York', open: [9, 30], close: [16, 0] },
}

const fmts = new Map<string, Intl.DateTimeFormat>()
export function local(t: number, tz: string) {
  let f = fmts.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short',
    })
    fmts.set(tz, f)
  }
  const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute, weekday: p.weekday }
}

const mins = ([h, m]: [number, number]) => h * 60 + m

/** Horario normal. Los feriados se detectan aparte, porque ese día no llegan precios nuevos. */
export function isOpen(market: Market, t: number): boolean {
  const s = sessions[market]
  if (!s) return true
  const l = local(t, s.tz)
  return l.weekday !== 'Sat' && l.weekday !== 'Sun' && l.minutes >= mins(s.open) && l.minutes < mins(s.close)
}

/** ¿La vela diaria que abrió en `barT` ya cerró en el momento `now`? */
export function dailyBarClosed(market: Market, barT: number, now: number): boolean {
  const s = sessions[market]
  if (!s) return now >= barT + 86_400_000
  const bar = local(barT, s.tz), cur = local(now, s.tz)
  return bar.date < cur.date || (bar.date === cur.date && cur.minutes >= mins(s.close) + 20)
}

export function marketStatuses(now: number): MarketStatus[] {
  const step = 5 * 60_000
  const cdmx = (t: number) =>
    new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(t)
  const out: MarketStatus[] = (Object.keys(sessions) as Market[]).map((market) => {
    const open = isOpen(market, now)
    const base = Math.ceil(now / step) * step
    const flip = (from: number, state: boolean) => {
      for (let t = from; t < from + 5 * 86_400_000; t += step) if (isOpen(market, t) === state) return t
      return null
    }
    const nextChange = flip(base, !open)
    const nextOpen = flip(open ? (nextChange ?? base) : base, true)
    const nextClose = nextOpen === null ? null : flip(nextOpen, false)
    return {
      market, name: sessions[market]!.name, open, nextChange,
      hours: nextOpen && nextClose ? `${cdmx(nextOpen)} a ${cdmx(nextClose)}` : '',
    }
  })
  out.push({ market: 'crypto', name: 'Criptomonedas', open: true, nextChange: null, hours: 'Todo el día' })
  return out
}
