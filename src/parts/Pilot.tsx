import type { Market, Position, Snapshot } from '../../shared/types.ts'
import { useId, useState, type ReactNode } from 'react'
import { pilotLevels, pilotRule, type Levels } from '../../bot/autopilot.ts'
import { Switch } from '@/components/ui/switch'
import type { BotData } from '@/lib/data'
import { dayTime, price } from '@/lib/format'
import { useLinked } from '@/lib/trading'
import { SellPlan } from '@/parts/SellPlan'
import { LinkForm, useOrder } from '@/parts/Trading'

/** Los precios exactos en que vendería, en filas. */
export function LevelRows({ l, now, currency }: { l: Levels; now: number; currency: string }) {
  const rows: [string, string][] = []
  if (l.half) rows.push(['Vende la mitad si sube a', price(l.half, currency)])
  if (l.stop) rows.push([l.monthly ? 'Vende si en la revisión está debajo de' : 'Vende todo si baja a', price(l.stop, currency)])
  if (l.until) rows.push(['Vende lo que quede el', dayTime(l.until)])
  if (!rows.length) return null
  const below = l.monthly && l.stop && now < l.stop, doubled = l.half && now >= l.half
  return (
    <>
      <dl className="mt-3 space-y-2 text-sm">
        {rows.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-4"><dt className="text-muted-foreground">{k}</dt><dd className="shrink-0 font-semibold tabular-nums">{v}</dd></div>)}
      </dl>
      {below && <p className="mt-3 text-sm font-medium">Hoy ya está debajo de ese precio. Si sigue así en la próxima revisión, la venderá.</p>}
      {doubled && <p className="mt-3 text-sm font-medium">Ya duplicó tu precio de compra, así que venderá la mitad en unos minutos.</p>}
    </>
  )
}

function Row({ on, onChange, disabled, children }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; children?: ReactNode }) {
  const id = useId()
  return (
    <div className="rounded-2xl bg-muted p-4">
      <div className="flex items-center justify-between gap-4">
        <p><span id={id} className="block font-semibold">Piloto automático</span><span id={`${id}-d`} className="block text-sm text-muted-foreground">{on ? 'El bot la vigila y la vende por ti' : 'Que el bot la venda por ti'}</span></p>
        <Switch on={on} onChange={onChange} disabled={disabled} aria-labelledby={id} aria-describedby={`${id}-d`} />
      </div>
      {children}
    </div>
  )
}

const Rule = ({ children }: { children: string }) => <p className="mt-3 border-t pt-3 text-sm">{children}</p>

/** Al comprar: apagado al inicio; encendido enseña cuándo vendería. */
export function PilotChoice({ market, currency, px, average, on, onChange, disabled }: { market: Market; currency: string; px?: number; average?: number | null; on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  // La fecha se cuenta desde la compra, que aún no pasa.
  const l = px ? { ...pilotLevels(market, px, px, average, 0), until: undefined } : {}
  return (
    <Row on={on} onChange={onChange} disabled={disabled}>
      {on && <><Rule>{pilotRule(market)}</Rule>{px !== undefined && <LevelRows l={l} now={px} currency={currency} />}</>}
    </Row>
  )
}

/** En una compra ya hecha. */
export function PilotBox({ x, snap, onData }: { x: Position; snap: Snapshot; onData: (d: BotData) => void }) {
  const linked = useLinked()
  const [asking, setAsking] = useState(false)
  const o = useOrder(onData, 0)
  const [next, setNext] = useState(!!x.auto)
  const on = o.busy ? next : !!x.auto
  const average = snap.watch.find((w) => w.symbol === x.symbol)?.average
  const change = (v: boolean) => {
    if (!linked) { setAsking(true); return }
    setNext(v); o.edit()
    o.send({ side: 'piloto', positionId: x.id, on: v }).catch(() => {})
  }
  return (
    <div className="mt-6 space-y-3">
      <Row on={on} onChange={change} disabled={o.busy}>
        {on ? x.auto && <SellPlan x={x} average={average} /> : <><Rule>{pilotRule(x.market)}</Rule><LevelRows l={{ ...pilotLevels(x.market, x.entryPrice, x.lastPrice, average, 0, x.halfSold), until: undefined }} now={x.lastPrice} currency={x.currency} /></>}
      </Row>
      {asking && !linked && <LinkForm />}
      {o.error && <p role="alert" className="text-sm text-down">{o.error}</p>}
    </div>
  )
}
