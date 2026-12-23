import { Check, ChevronLeft, Clock, Search } from 'lucide-react'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ThinkingOrb } from 'thinking-orbs'
import type { Instrument, PendingOrder, Position, Snapshot } from '../../shared/types.ts'
import { orderCost } from '../../bot/broker.ts'
import { isOpen } from '../../bot/calendar.ts'
import { costs } from '../../bot/config.ts'
import { catalog, MIN_ORDER_MXN } from '../../bot/orders.ts'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { marketName, TELEGRAM_URL } from '@/lib/copy'
import type { BotData } from '@/lib/data'
import { money, money0, pct, price, tone } from '@/lib/format'
import { link, order, useLinked, type OrderResult } from '@/lib/trading'
import { cn } from '@/lib/utils'
import { Sheet } from '@/parts/Sheet'

const field = 'h-12 w-full min-w-0 rounded-xl border bg-background px-3.5 text-base outline-none placeholder:text-muted-foreground focus:border-primary'
const main = 'press flex h-12 w-full shrink-0 items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-primary-foreground disabled:opacity-45'

/** Envía una orden. Si se corta la conexión, el siguiente intento usa el mismo número y no se duplica. */
function useOrder(onData: (d: BotData) => void) {
  const id = useRef<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<OrderResult | null>(null)
  const send = async (o: Parameters<typeof order>[1]) => {
    if (busy) return
    setBusy(true); setError('')
    id.current ??= crypto.randomUUID()
    try { const r = await order(id.current, o); id.current = null; setDone(r); onData(r.data) } catch (e) { setError((e as Error).message) }
    setBusy(false)
  }
  /** Al cambiar el monto ya es otra orden. */
  const edit = () => { id.current = null; setError('') }
  return { busy, error, done, send, edit }
}

/** Una sola vez por teléfono: el código llega al Telegram de Fabian y nadie más lo recibe. */
function LinkForm() {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (code.length !== 6 || busy) return
    setBusy(true); setError('')
    try { await link(code) } catch (x) { setError((x as Error).message); setCode(''); setBusy(false) }
  }
  return (
    <form onSubmit={submit} className="rounded-2xl bg-muted p-4">
      <p className="font-semibold">Vincula este teléfono</p>
      <p className="mt-1 text-sm text-muted-foreground">La página es pública, así que solo opera quien tenga un código de tu Telegram. Se hace una vez.</p>
      <a href={`${TELEGRAM_URL}?start=vincular`} target="_blank" rel="noreferrer" className="press mt-4 grid h-11 place-items-center rounded-xl bg-card text-sm font-semibold text-primary">Pedir código en Telegram</a>
      <div className="mt-3 flex gap-2">
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" aria-label="Código de 6 números" placeholder="Código" className={cn(field, 'h-11 tabular-nums')} />
        <button disabled={code.length !== 6 || busy} className="press h-11 shrink-0 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-45">{busy ? 'Revisando' : 'Vincular'}</button>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-down">{error}</p>}
    </form>
  )
}

function Result({ r }: { r: OrderResult }) {
  const t = r.trade, wait = r.pending
  return (
    <div role="status" className="rounded-2xl bg-muted p-5 text-center">
      <span className={cn('mx-auto grid size-12 place-items-center rounded-full text-white', t ? 'bg-primary' : 'bg-muted-foreground')}>{t ? <Check aria-hidden className="size-6" /> : <Clock aria-hidden className="size-6" />}</span>
      {t && <>
        <p className="mt-3 text-lg font-semibold">{t.side === 'compra' ? 'Compraste' : 'Vendiste'} {t.name}</p>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">{t.side === 'compra' ? `Pagaste ${money(t.grossMXN + t.costsMXN)}` : `Recibiste ${money(t.grossMXN - t.costsMXN)}`}, con {money(t.costsMXN)} de comisión.</p>
        {t.pnlMXN !== undefined && <p className={cn('mt-1 font-semibold tabular-nums', tone(t.pnlMXN))}>{t.pnlMXN >= 0 ? 'Ganaste' : 'Perdiste'} {money(Math.abs(t.pnlMXN))} ({pct(t.pnlPct!)})</p>}
      </>}
      {wait && <>
        <p className="mt-3 text-lg font-semibold">Orden en espera</p>
        <p className="mt-1 text-sm text-muted-foreground">La {wait.side} de {wait.name} se hará cuando su bolsa abra y llegue un precio nuevo. Puedes cancelarla en Inicio.</p>
      </>}
    </div>
  )
}

const Send = ({ busy, children, ...p }: { busy: boolean; children: ReactNode; disabled?: boolean; onClick: () => void }) => (
  <button type="button" {...p} disabled={busy || p.disabled} className={main}>{busy ? 'Haciendo la orden' : children}</button>
)

export function SellBox({ x, held, snap, waiting, onData }: { x: Position; held: boolean; snap: Snapshot; waiting: boolean; onData: (d: BotData) => void }) {
  const linked = useLinked()
  const [open, setOpen] = useState(false)
  const [part, setPart] = useState<'25' | '50' | '100'>('100')
  const o = useOrder(onData)
  if (o.done) return <div className="mt-6"><Result r={o.done} /></div>
  if (waiting) return <p className="mt-6 rounded-xl bg-muted p-3 text-sm">Tu venta espera a que abra la bolsa.</p>
  if (!held) return null
  if (!open) return <button type="button" onClick={() => setOpen(true)} className={cn(main, 'mt-6')}>Vender</button>
  if (!linked) return <div className="mt-6"><LinkForm />{o.error && <p role="alert" className="mt-3 text-sm text-down">{o.error}</p>}</div>
  const f = +part / 100, gross = x.valueMXN * f
  const fee = Math.min(gross, orderCost(x.market, 'venta', gross, x.qty * f, snap.fx) + gross * costs[x.market].slippage)
  return (
    <div className="mt-6 space-y-3">
      <SegmentedControl aria-label="Cuánto vender" value={part} onChange={(v) => { setPart(v); o.edit() }} options={[{ value: '25', label: '25%' }, { value: '50', label: 'La mitad' }, { value: '100', label: 'Todo' }]} />
      <p className="text-sm text-muted-foreground">Recibirías cerca de <span className="font-semibold text-foreground tabular-nums">{money(gross - fee)}</span>, ya sin {money(fee)} de costos.{!isOpen(x.market, Date.now()) && ' Su bolsa está cerrada: la venta esperará a que abra.'}</p>
      <Send busy={o.busy} onClick={() => o.send({ side: 'venta', positionId: x.id, fraction: f })}>{part === '100' ? 'Vender todo' : part === '50' ? 'Vender la mitad' : 'Vender 25%'}</Send>
      {o.error && <p role="alert" className="text-sm text-down">{o.error}</p>}
    </div>
  )
}

export interface Buying { inst?: Instrument }

export function BuySheet({ buying, onClose, ...p }: { buying: Buying | null; onClose: () => void; snap: Snapshot; live: Record<string, number>; cash: number; now: number; onData: (d: BotData) => void }) {
  return (
    <Sheet open={!!buying} onClose={onClose} label="Comprar">
      {buying && <BuyFlow start={buying.inst} onClose={onClose} {...p} />}
    </Sheet>
  )
}

function BuyFlow({ start, onClose, snap, live, cash, now, onData }: { start?: Instrument; onClose: () => void; snap: Snapshot; live: Record<string, number>; cash: number; now: number; onData: (d: BotData) => void }) {
  const linked = useLinked()
  const [inst, setInst] = useState(start)
  const [q, setQ] = useState('')
  const [amount, setAmount] = useState('500')
  const o = useOrder(onData)
  const watch = (s: string) => snap.watch.find((w) => w.symbol === s)
  const priceOf = (s: string) => live[s] ?? watch(s)?.price
  const close = <button type="button" onClick={onClose} className="press h-12 w-full shrink-0 rounded-xl bg-muted font-semibold">{o.done ? 'Listo' : 'Cerrar'}</button>

  if (o.done) return <div className="space-y-4"><Result r={o.done} />{close}</div>
  if (!inst) {
    const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const t = norm(q.trim())
    const list = catalog.filter((c) => !t || norm(c.name).includes(t) || norm(c.symbol).startsWith(t) || norm(marketName[c.market]).includes(t))
    return (
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Comprar</h2>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">Tienes {money(cash)} en efectivo.</p>
        <label className="relative mt-4 block"><Search aria-hidden className="absolute top-4 left-3.5 size-4 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" placeholder="Bitcoin, Walmart, Londres" autoComplete="off" autoCorrect="off" className={cn(field, 'pl-10')} /></label>
        <ul className="mt-2 h-[46dvh] divide-y overflow-y-auto overscroll-contain sm:h-[60dvh]">
          {list.map((c) => {
            const px = priceOf(c.symbol), ch = watch(c.symbol)?.change1d
            return (
              <li key={c.symbol}>
                <button type="button" onClick={() => setInst(c)} className="flex w-full items-center gap-3 py-3 text-left">
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{c.name}</span><span className="block text-sm text-muted-foreground">{marketName[c.market]}</span></span>
                  {px !== undefined && <span className="text-right text-sm tabular-nums"><span className="block font-semibold">{price(px, c.currency)}</span>{ch != null && <span className={tone(ch)}>{pct(ch)}</span>}</span>}
                </button>
              </li>
            )
          })}
          {!list.length && <li className="py-4 text-sm text-muted-foreground">No está en la lista. Si es una moneda, búscala en Vigila, en «Revisar una moneda».</li>}
        </ul>
      </div>
    )
  }

  const px = priceOf(inst.symbol), n = +amount || 0
  const qty = px ? n / px / (snap.fx[inst.currency] ?? 1) : 0
  const fee = n > 0 && px ? Math.min(n, orderCost(inst.market, 'compra', n, qty, snap.fx) + n * costs[inst.market].slippage) : 0
  const bad = n > cash + 0.005 ? 'No te alcanza el efectivo.' : n > 0 && n < MIN_ORDER_MXN ? `El mínimo es de ${money0(MIN_ORDER_MXN)}.` : ''
  const chips = [250, 500, 1000, 3000].filter((c) => c <= cash)
  const set = (v: string) => { setAmount(v); o.edit() }
  return (
    <div className="space-y-4">
      <div>
        {!start && <button type="button" onClick={() => { setInst(undefined); o.edit() }} className="-ml-1 mb-2 flex h-9 items-center text-sm font-medium text-primary"><ChevronLeft aria-hidden className="size-5" />Todas</button>}
        <p className="text-sm text-muted-foreground">{marketName[inst.market]}{px ? ` · ${price(px, inst.currency)}` : ''}</p>
        <h2 className="mt-0.5 text-2xl font-bold tracking-tight">Comprar {inst.name}</h2>
      </div>
      {!linked ? <LinkForm /> : <>
        <label className="block">
          <span className="text-sm text-muted-foreground">Cuánto, en pesos</span>
          <span className="mt-1 flex items-baseline gap-1 text-5xl font-bold tracking-tight"><span aria-hidden className="text-muted-foreground">$</span>
            <input value={amount} onChange={(e) => set(e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 9))} inputMode="decimal" className="w-full min-w-0 bg-transparent tabular-nums outline-none" /></span>
        </label>
        <div className="flex flex-wrap gap-2">
          {chips.map((c) => <button key={c} type="button" aria-pressed={n === c} onClick={() => set(String(c))} className={cn('press h-10 rounded-full px-4 text-sm font-semibold tabular-nums', n === c ? 'bg-primary text-primary-foreground' : 'bg-muted')}>{money0(c)}</button>)}
          <button type="button" onClick={() => set((Math.floor(cash * 100) / 100).toString())} className="press h-10 rounded-full bg-muted px-4 text-sm font-semibold">Todo</button>
        </div>
        <p className="text-sm text-muted-foreground">Tienes {money(cash)} en efectivo.{fee > 0 && ` De tu compra, cerca de ${money(fee)} se va en costos.`}{inst.market === 'dex' && ' Si la moneda tiene poco dinero, el costo real puede ser mayor.'}{!isOpen(inst.market, now) && ' Su bolsa está cerrada: la compra esperará a que abra.'}</p>
        <Send busy={o.busy} disabled={!n || !!bad} onClick={() => o.send({ side: 'compra', symbol: inst.symbol, amountMXN: n })}>{n > 0 ? `Comprar ${money(n)}` : 'Comprar'}</Send>
        {(bad || o.error) && <p role="alert" className="text-sm text-down">{bad || o.error}</p>}
      </>}
      {close}
    </div>
  )
}

export function PendingList({ orders, onData }: { orders: PendingOrder[]; onData: (d: BotData) => void }) {
  const linked = useLinked()
  if (!orders.length) return null
  return (
    <div className="mt-2 border-t pt-4">
      <h3 className="text-sm font-semibold">Órdenes en espera</h3>
      <ul className="divide-y">{orders.map((x) => <PendingRow key={x.id} x={x} linked={linked} onData={onData} />)}</ul>
    </div>
  )
}

function PendingRow({ x, linked, onData }: { x: PendingOrder; linked: boolean; onData: (d: BotData) => void }) {
  const o = useOrder(onData)
  return (
    <li className="py-3 text-sm">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.side === 'compra' ? `Comprar ${money(x.amountMXN!)} de ${x.name}` : `Vender ${x.fraction === 1 ? 'todo' : pct(x.fraction!, 0).replace('+', '')} de ${x.name}`}</span><span className="text-muted-foreground">Espera a que abra {marketName[x.market]}</span></span>
        {o.busy ? <ThinkingOrb state="working" size={20} /> : linked && <button type="button" onClick={() => o.send({ side: 'cancelar', orderId: x.id })} className="press h-9 rounded-full bg-muted px-4 font-semibold text-primary">Cancelar</button>}
      </div>
      {o.error && <p role="alert" className="mt-2 text-down">{o.error}</p>}
    </li>
  )
}
