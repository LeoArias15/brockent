import type { Position } from '../../shared/types.ts'
import { pilotRule, sellLevels } from '../../bot/autopilot.ts'
import { CategoryBar } from '@/components/tremor/category-bar'
import { strategyCopy } from '@/lib/copy'
import { dayTime, price } from '@/lib/format'

/** Dónde está el precio entre el punto en que vende para cuidar el dinero y el punto en que cobra. */
export function SellPlan({ x, average }: { x: Position; average?: number | null }) {
  const l = sellLevels(x, average), stop = l.stop
  const top = l.half ?? l.peak ?? Math.max(x.peak, x.lastPrice)
  const below = stop !== undefined && x.lastPrice < stop
  return (
    <>
      {stop !== undefined && top > stop && (
        <div className="mt-3">
          <CategoryBar
            aria-label={`Precio actual ${price(x.lastPrice, x.currency)}, entre ${price(stop, x.currency)} y ${price(top, x.currency)}`}
            values={[Math.max(0, Math.min(x.entryPrice, top) - stop), Math.max(0, top - Math.max(x.entryPrice, stop))]} colors={['bg-down/55', 'bg-up/55']} marker={x.lastPrice - stop}
          />
          <div className="mt-3 flex justify-between gap-4 text-sm">
            <p><span className="block text-muted-foreground">{l.monthly ? 'Vende si en la revisión está debajo de' : 'Vende si baja a'}</span><span className="font-semibold">{price(stop, x.currency)}</span></p>
            <p className="text-right"><span className="block text-muted-foreground">{l.half ? 'Vende la mitad en' : 'Punto más alto'}</span><span className="font-semibold">{price(top, x.currency)}</span></p>
          </div>
        </div>
      )}
      {below && l.monthly && <p className="mt-3 text-sm font-medium">Hoy está debajo de {price(stop, x.currency)}. Si sigue así en la próxima revisión, la venderá.</p>}
      <p className="mt-3 text-sm text-muted-foreground">{x.auto ? pilotRule(x.market) : strategyCopy[x.strategy].sells}{l.until && ` Su límite es el ${dayTime(l.until)}.`}</p>
    </>
  )
}
