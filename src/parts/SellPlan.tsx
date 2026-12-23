import type { Position } from '../../shared/types.ts'
import { BREAKOUT_TRAIL, MEME_MAX_HOLD_MS } from '../../bot/strategies.ts'
import { CategoryBar } from '@/components/tremor/category-bar'
import { strategyCopy } from '@/lib/copy'
import { dayTime, price } from '@/lib/format'

/** Dónde está el precio entre el punto en que vende para cuidar el dinero y el punto en que cobra. */
export function SellPlan({ x }: { x: Position }) {
  const peak = Math.max(x.peak, x.lastPrice), meme = x.strategy === 'salto_memecoin'
  const stop = meme ? 0.75 * peak : x.strategy === 'ruptura_volumen' ? BREAKOUT_TRAIL * peak : null
  const goal = meme && !x.halfSold ? 2 * x.entryPrice : null
  const top = goal ?? peak
  return (
    <>
      {stop !== null && top > stop && (
        <div className="mt-3">
          <CategoryBar
            aria-label={`Precio actual ${price(x.lastPrice, x.currency)}, entre ${price(stop, x.currency)} y ${price(top, x.currency)}`}
            values={[Math.max(0, Math.min(x.entryPrice, top) - stop), Math.max(0, top - Math.max(x.entryPrice, stop))]} colors={['bg-down/55', 'bg-up/55']} marker={x.lastPrice - stop}
          />
          <div className="mt-3 flex justify-between gap-4 text-sm">
            <p><span className="block text-muted-foreground">Vende si baja a</span><span className="font-semibold">{price(stop, x.currency)}</span></p>
            <p className="text-right"><span className="block text-muted-foreground">{goal ? 'Vende la mitad en' : 'Punto más alto'}</span><span className="font-semibold">{price(top, x.currency)}</span></p>
          </div>
        </div>
      )}
      <p className="mt-3 text-sm text-muted-foreground">{strategyCopy[x.strategy].sells}{meme && ` Su límite es el ${dayTime(x.openedAt + MEME_MAX_HOLD_MS)}.`}</p>
    </>
  )
}
