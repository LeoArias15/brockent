import type { Snapshot } from '../../shared/types.ts'
import { Marquee } from '@/components/magicui/marquee'
import { pct, price, tone } from '@/lib/format'
import { cn } from '@/lib/utils'

const picks = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'USDTMXN', 'AAPL', 'NVDA', 'WALMEX.MX', 'BIMBOA.MX', 'SHEL.L', 'EMAAR.AE', 'DOGEUSDT', 'PEPEUSDT', 'BONKUSDT', 'AMZN']

/** Cinta de precios. Los de cripto se mueven al segundo; se detiene al pasar el cursor. */
export function Ticker({ snap, live }: { snap: Snapshot; live: Record<string, number> }) {
  const items = picks.flatMap((s) => snap.watch.find((w) => w.symbol === s) ?? [])
  if (items.length < 5) return null
  return (
    <Marquee pauseOnHover repeat={3} aria-label="Precios" className="mask-x-from-94% mask-x-to-100% mb-3 p-0 [--duration:70s] [--gap:2rem]">
      {items.map((w) => (
        <span key={w.symbol} className="flex items-baseline gap-2 py-1 text-sm whitespace-nowrap">
          <span className="font-semibold">{w.name}</span>
          <span className="text-muted-foreground">{price(live[w.symbol] ?? w.price, w.currency)}</span>
          {w.change1d !== null && <span className={cn('font-medium', tone(w.change1d))}>{pct(w.change1d)}</span>}
        </span>
      ))}
    </Marquee>
  )
}
