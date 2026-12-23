import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react'
import { useMemo, useState, type CSSProperties } from 'react'
import type { Position, Snapshot, Trade } from '../../shared/types.ts'
import Timeline from '@/components/arc/timeline/timeline'
import { BudgetDonut } from '@/components/bencho/budget-donut/BudgetDonut'
import { Sparkline } from '@/components/charts/sparkline'
import { Drawer } from '@/components/motion/drawer'
import { NumberTicker } from '@/components/motion/number-ticker'
import SpotlightCard from '@/components/reactbits/spotlight-card'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { bucketInfo, marketName, strategyCopy } from '@/lib/copy'
import type { Wallet } from '@/lib/data'
import { dayTime, money, pct, price, signed, tone } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Delta } from '@/parts/Delta'
import { EquityChart } from '@/parts/EquityChart'
import { Days } from '@/parts/Days'
import { SellPlan } from '@/parts/SellPlan'
import { WorldDay } from '@/parts/WorldDay'

const ranges = { dia: 86_400_000, semana: 7 * 86_400_000, todo: Infinity }
type Range = keyof typeof ranges

export function Home({ w, snap, now }: { w: Wallet; snap: Snapshot; now: number }) {
  const [range, setRange] = useState<Range>('todo')
  const [open, setOpen] = useState<Position | null>(null)
  const points = useMemo(() => {
    const cut = snap.updatedAt - ranges[range]
    const old = w.p.equity.filter((e) => e.t >= cut)
    return [...(old.length ? old : w.p.equity.slice(-1)), { t: Math.max(now, snap.updatedAt), v: w.value }]
  }, [w, snap.updatedAt, range, now])
  const cats = [
    ...(['stocks', 'crypto', 'memecoins'] as const).map((b) => ({ ...bucketInfo[b], amount: w.p.positions.filter((x) => x.bucket === b).reduce((s, x) => s + x.valueMXN, 0) })),
    { ...bucketInfo.cash, amount: w.p.cash },
  ].filter((c) => c.amount > 0)
  const sells = w.p.trades.filter((t) => t.side === 'venta')
  const wins = sells.filter((t) => t.pnlMXN! > 0).length

  return (
    <div className="space-y-4 sm:space-y-5">
      <SpotlightCard
        role="region" aria-labelledby="valor" className="rounded-[20px]" spotlightColor="var(--primary)" spotlightSize={420} intensity={0.14} flare={false}
        style={{ '--spotlight-card-surface': 'var(--card)', '--spotlight-card-border': 'var(--border)', '--spotlight-card-shadow': 'none' } as CSSProperties}
      >
      <div className="grid lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 p-5 sm:p-7">
          <h1 id="valor" className="text-sm font-medium text-muted-foreground">Tu cartera ficticia</h1>
          <div className="mt-1 text-[2.6rem] leading-none font-bold tracking-tight sm:text-6xl">
            <NumberTicker value={w.value} decimals={2} format={money} startOnView={false} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <Delta value={w.gainPct}>{pct(w.gainPct, 2)}</Delta>
            <span className={cn('font-semibold tabular-nums', tone(w.gainPct))}>{signed(w.gain)}</span>
            <span className="text-muted-foreground">desde que empezó{w.day !== null && <> · <span className="tabular-nums">{signed(w.day)}</span> en 24 horas</>}</span>
          </div>
          <div className="mt-6 h-56 sm:h-64 lg:h-84"><EquityChart points={points} base={w.p.initialCash} long={points.at(-1)!.t - points[0].t > 2 * 86_400_000} /></div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <SegmentedControl size="sm" aria-label="Periodo de la gráfica" value={range} onChange={setRange} options={[{ value: 'dia', label: '24 horas' }, { value: 'semana', label: '7 días' }, { value: 'todo', label: 'Todo' }]} />
            <p className="text-xs text-muted-foreground">La línea punteada son tus {money(w.p.initialCash)} iniciales.</p>
          </div>
        </div>
        <div className="border-t p-5 sm:p-7 lg:border-t-0 lg:border-l">
          <BudgetDonut key={cats.length} title="En qué está tu dinero" cats={cats} />
          <dl className="mt-6 grid grid-cols-2 gap-4 border-t pt-5 text-sm">
            <div><dt className="text-muted-foreground">Ventas ganadoras</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{sells.length ? `${wins} de ${sells.length}` : 'Sin ventas aún'}</dd></div>
            <div><dt className="text-muted-foreground">Comisiones pagadas</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{money(w.p.costsPaid)}</dd></div>
          </dl>
          <Days equity={w.p.equity} value={w.value} base={w.p.initialCash} now={now} />
        </div>
      </div>
      </SpotlightCard>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 sm:gap-5 lg:grid-cols-2">
        <section className="panel p-5 sm:p-6" aria-labelledby="tiene">
          <h2 id="tiene" className="text-base font-semibold">Lo que tiene comprado</h2>
          {w.p.positions.length === 0 && <p className="mt-3 text-sm text-muted-foreground">Nada por ahora. En cuanto una regla se cumpla, compra solo y aparece aquí.</p>}
          <ul className="mt-2 divide-y">
            {[...w.p.positions].sort((a, b) => b.valueMXN - a.valueMXN).map((x) => {
              const g = x.valueMXN / x.costMXN - 1
              const s = snap.watch.find((q) => q.symbol === x.symbol)?.spark ?? []
              return (
                <li key={x.id}>
                  <button type="button" onClick={() => setOpen(x)} className="group flex w-full items-center gap-3 rounded-lg py-3.5 text-left">
                    <span aria-hidden className="h-9 w-1 shrink-0 rounded-full" style={{ background: bucketInfo[x.bucket].hue }} />
                    <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{x.name}</span><span className="block truncate text-sm text-muted-foreground">{marketName[x.market]}</span></span>
                    {s.length > 5 && <span className="hidden w-24 sm:block"><Sparkline data={s} label={`Precio reciente de ${x.name}`} height={32} showDelta={false} interactive={false} color="var(--muted-foreground)" /></span>}
                    <span className="text-right"><span className="block font-semibold tabular-nums">{money(x.valueMXN)}</span><span className={cn('block text-sm font-medium tabular-nums', tone(g))}>{pct(g)}</span></span>
                    <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>

        <section className="panel p-5 sm:p-6" aria-labelledby="movs">
          <h2 id="movs" className="mb-2 text-base font-semibold">Movimientos</h2>
          {w.p.trades.length === 0 ? <p className="text-sm text-muted-foreground">Todavía no ha comprado ni vendido.</p> : (
            <Timeline label="Movimientos" now={now} headingLevel={3} maxHeight={420} events={w.p.trades.slice(-60).map((t) => event(t))} />
          )}
        </section>
      </div>

      <WorldDay now={now} />

      <Drawer open={!!open} onOpenChange={(o) => !o && setOpen(null)} ariaLabel={open ? `Detalle de ${open.name}` : 'Detalle'} labels={{ close: 'Cerrar' }} className="safe-drawer w-full max-w-md overflow-y-auto bg-card p-6">
        {open && <Detail x={w.p.positions.find((p) => p.id === open.id) ?? open} onClose={() => setOpen(null)} />}
      </Drawer>
    </div>
  )
}

function event(t: Trade) {
  const buy = t.side === 'compra'
  return {
    id: t.id, at: t.t, actor: buy ? 'Compró' : 'Vendió', title: t.name, tone: 'neutral' as const,
    icon: buy ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />,
    meta: buy ? money(t.grossMXN + t.costsMXN) : `${t.pnlMXN! >= 0 ? 'Ganó' : 'Perdió'} ${money(Math.abs(t.pnlMXN!))} (${pct(t.pnlPct!)})`,
    detail: (
      <div className="space-y-1 text-sm">
        <p>{t.reason}</p>
        <p className="text-muted-foreground">Precio {price(t.price, t.currency)} · costos {money(t.costsMXN)} · {strategyCopy[t.strategy].name}</p>
      </div>
    ),
  }
}

function Detail({ x, onClose }: { x: Position; onClose: () => void }) {
  const g = x.valueMXN - x.costMXN
  const rows: [string, string][] = [
    ['Pagó', money(x.costMXN)], ['Precio de compra', price(x.entryPrice, x.currency)], ['Precio actual', price(x.lastPrice, x.currency)], ['Punto más alto', price(Math.max(x.peak, x.entryPrice), x.currency)], ['Comprado', dayTime(x.openedAt)],
  ]
  return (
    <div className="flex min-h-full flex-col">
      <p className="text-sm text-muted-foreground">{marketName[x.market]}</p>
      <h2 className="mt-0.5 text-2xl font-bold tracking-tight">{x.name}</h2>
      <p className="mt-4 text-4xl font-bold tracking-tight tabular-nums">{money(x.valueMXN)}</p>
      <div className="mt-2 flex items-center gap-2 text-sm"><Delta value={g / x.costMXN}>{pct(g / x.costMXN)}</Delta><span className={cn('font-semibold tabular-nums', tone(g / x.costMXN))}>{signed(g)}</span></div>
      <dl className="mt-6 divide-y border-y text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium tabular-nums">{v}</dd></div>)}
      </dl>
      <h3 className="mt-6 text-sm font-semibold">Por qué la compró</h3>
      <p className="mt-1 text-sm text-muted-foreground">{x.reason}</p>
      <h3 className="mt-5 text-sm font-semibold">Cuándo la va a vender</h3>
      <SellPlan x={x} />
      {x.dex && /^https:\/\/dexscreener\.com\//.test(x.dex.url) && <a href={x.dex.url} target="_blank" rel="noreferrer" className="mt-5 text-sm font-semibold text-primary underline-offset-4 hover:underline">Ver su gráfica en DEX Screener</a>}
      <button type="button" onClick={onClose} className="press mt-8 h-11 shrink-0 rounded-xl bg-muted font-semibold">Cerrar</button>
    </div>
  )
}
