import { useMemo } from 'react'
import type { Market } from '../../shared/types.ts'
import { isOpen, local } from '../../bot/calendar.ts'
import { clock, TZ } from '@/lib/format'
import { cn } from '@/lib/utils'

const rows: { market: Market; name: string }[] = [
  { market: 'AE', name: 'Dubái' }, { market: 'UK', name: 'Londres' }, { market: 'US', name: 'EE. UU.' }, { market: 'MX', name: 'México' }, { market: 'crypto', name: 'Cripto' },
]
const STEP = 10, DAY = 1440

/** El día completo en hora de México: qué bolsa está abierta y a qué hora le toca a la siguiente. */
export function WorldDay({ now }: { now: number }) {
  const minute = local(now, TZ).minutes
  const slot = Math.floor(now / 600_000)
  const bars = useMemo(() => {
    const start = now - minute * 60_000
    return rows.map((r) => {
      let from = -1, to = -1
      for (let m = 0; m < DAY; m += STEP) if (isOpen(r.market, start + m * 60_000)) { if (from < 0) from = m; to = m + STEP }
      return { ...r, from, to }
    })
    // Basta recalcular cada diez minutos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot])
  const at = (m: number) => `${(m / DAY) * 100}%`
  const label = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  const open = bars.filter((b) => b.market !== 'crypto' && minute >= b.from && minute < b.to)
  const next = bars.filter((b) => b.from > minute).sort((a, b) => a.from - b.from)[0]
  return (
    <section className="panel p-5 sm:p-6" aria-labelledby="dia">
      <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="dia" className="text-base font-semibold">El día de los mercados</h2>
        <p className="text-sm text-muted-foreground">
          {open.length ? `Abierto ahora: ${open.map((o) => o.name).join(', ')}.` : next ? `Sigue ${next.name}, a las ${label(next.from)}.` : 'Las bolsas ya cerraron por hoy.'} Cripto no cierra.
        </p>
      </div>
      <div className="relative grid grid-cols-[4rem_1fr] gap-x-3 sm:grid-cols-[6rem_1fr]">
        <div className="space-y-2">
          {bars.map((b) => <div key={b.market} className="flex h-7 items-center truncate text-[13px] text-muted-foreground sm:text-sm">{b.name}</div>)}
        </div>
        <div className="relative space-y-2">
          {bars.map((b) => {
            const on = minute >= b.from && minute < b.to
            // Cuando la línea de la hora cae sobre el texto, el texto va al otro lado de la línea.
            const under = minute >= b.from - 10 && minute < Math.min(b.to, b.from + (b.market === 'crypto' ? 360 : 200))
            return (
              <div key={b.market} className="relative h-7 rounded-lg bg-muted">
                {b.from >= 0 && (
                  <div
                    className={cn('absolute inset-y-0 flex items-center overflow-hidden rounded-lg px-2 text-xs font-medium whitespace-nowrap tabular-nums', on ? 'bg-primary text-primary-foreground' : 'bg-border-strong text-foreground')}
                    style={{ left: at(b.from), width: at(b.to - b.from), ...(under ? { paddingLeft: `calc(${at(minute - b.from)} + 0.6rem)` } : {}) }}
                  >
                    <span className={b.market === 'crypto' ? '' : 'max-sm:sr-only'}>{b.market === 'crypto' ? 'Todo el día' : `${label(b.from)} a ${label(b.to)}`}</span>
                  </div>
                )}
              </div>
            )
          })}
          <div className="pointer-events-none absolute -inset-y-1 w-0.5 -translate-x-1/2 rounded-full bg-foreground ring-2 ring-card" style={{ left: at(minute) }}>
            <span className={cn('absolute -bottom-6 rounded-md bg-foreground px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-background', minute < 90 ? 'left-0' : minute > 1350 ? 'right-0' : '-translate-x-1/2')}>{clock(now)}</span>
          </div>
        </div>
        <div />
        <div className="relative mt-2 h-4 text-[11px] tabular-nums text-muted-foreground" aria-hidden>
          {[0, 6, 12, 18].map((h) => Math.abs(h * 60 - minute) > 100 && <span key={h} className={cn('absolute', Math.abs(h * 60 - minute) < 360 && 'max-sm:hidden', h > 0 && '-translate-x-1/2')} style={{ left: at(h * 60) }}>{label(h * 60)}</span>)}
        </div>
      </div>
    </section>
  )
}
