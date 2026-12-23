import type { Portfolio } from '../../shared/types.ts'
import { Tracker } from '@/components/tremor/tracker'
import { signed, TZ } from '@/lib/format'

const key = new Intl.DateTimeFormat('en-CA', { timeZone: TZ })
const label = new Intl.DateTimeFormat('es-MX', { timeZone: TZ, day: 'numeric', month: 'short' })

/** Ganancia o pérdida de cada día, en hora de México. Se llena de izquierda a derecha durante 30 días y luego avanza. */
export function Days({ equity, value, base, now }: { equity: Portfolio['equity']; value: number; base: number; now: number }) {
  const close = new Map<string, { t: number; v: number }>()
  for (const e of equity) close.set(key.format(e.t), e)
  close.set(key.format(now), { t: now, v: value })
  let prev = base
  const days = [...close.values()].map((d) => { const gain = d.v - prev; prev = d.v; return { t: d.t, gain } }).slice(-30)
  const up = days.filter((d) => d.gain > 0.004).length, down = days.filter((d) => d.gain < -0.004).length
  return (
    <div className="mt-5 border-t pt-5">
      <div className="mb-2 flex items-baseline justify-between text-sm"><h3 className="text-muted-foreground">Día por día</h3><p className="font-medium">{up} arriba, {down} abajo</p></div>
      <Tracker
        className="h-7" hoverEffect defaultBackgroundColor="bg-muted" aria-label={`Resultado de los últimos ${days.length} días`}
        data={Array.from({ length: 30 }, (_, i) => {
          const d = days[i]
          return d ? { key: i, color: d.gain > 0.004 ? 'bg-up' : d.gain < -0.004 ? 'bg-down' : 'bg-cash', tooltip: `${label.format(d.t)}: ${signed(d.gain)}` } : { key: i, tooltip: 'Todavía no llega' }
        })}
      />
    </div>
  )
}
