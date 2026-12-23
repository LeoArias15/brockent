import { BorderBeam } from 'border-beam'
import { Check, Search, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { ThinkingOrb } from 'thinking-orbs'
import type { Instrument, Snapshot, WatchItem } from '../../shared/types.ts'
import { MIN_AGE_DAYS, MIN_LIQUIDITY, passesFilters, search, type DexPair } from '../../bot/sources/dex.ts'
import { Sparkline } from '@/components/charts/sparkline'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { bucketOfMarket, marketName, strategyCopy } from '@/lib/copy'
import { ago, pct, price, tone } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Accordion } from '@/parts/Accordion'

type Filter = 'todo' | 'stocks' | 'crypto' | 'memecoins'

/** Primero las señales activas; luego las que cumplen más condiciones. */
const best = (w: WatchItem) => [...w.signals].sort((a, b) => ratio(b) - ratio(a))[0]
/** Solo espera a que su bolsa abra. */
const waits = (w: WatchItem) => w.blocked === 'Espera a que abra su bolsa.'
const ratio = (s: WatchItem['signals'][number]) => (s.enter ? 2 : 0) + s.checks.filter((c) => c.ok).length / Math.max(1, s.checks.length)

export function Opportunities({ onBuy, snap, held, live, now, dark }: { onBuy: (i: Instrument) => void; snap: Snapshot; held: Set<string>; live: Record<string, number>; now: number; dark: boolean }) {
  const [filter, setFilter] = useState<Filter>('todo')
  const [all, setAll] = useState(false)
  const list = snap.watch.filter((w) => w.signals.length && !held.has(w.symbol) && (filter === 'todo' || bucketOfMarket(w.market) === filter))
    .sort((a, b) => ratio(best(b)) - ratio(best(a)) || best(b).score - best(a).score)
  const shown = all ? list : list.slice(0, 8)
  const ready = (w: WatchItem) => best(w).enter
  const groups = [
    { title: 'Cumplen todo; esperan a que abra su bolsa', items: shown.filter((w) => ready(w) && waits(w)) },
    { title: 'Cumplen todo', items: shown.filter((w) => ready(w) && !waits(w)) },
    { title: 'Todavía les falta algo', items: shown.filter((w) => !ready(w)) },
  ].filter((g) => g.items.length)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <section className="panel min-w-0 p-5 sm:p-6" aria-labelledby="cerca">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 id="cerca" className="text-lg font-semibold">Lo que está vigilando</h1>
          <SegmentedControl<Filter> size="sm" aria-label="Filtrar" value={filter} onChange={(f) => { setFilter(f); setAll(false) }} options={[{ value: 'todo', label: 'Todo' }, { value: 'stocks', label: 'Acciones' }, { value: 'crypto', label: 'Cripto' }, { value: 'memecoins', label: 'Memes' }]} />
        </div>
        <p className="mt-2 text-sm text-muted-foreground">Compra cuando se cumplen todas las condiciones. Toca una para ver el detalle.</p>
        {groups.map((g) => <div key={g.title}>
        <h2 className="mt-5 text-sm font-semibold text-muted-foreground">{g.title}</h2>
        <ul className="mt-1 divide-y">
          {g.items.map((w) => {
            const s = best(w), px = live[w.symbol] ?? w.price
            return (
              <li key={w.symbol}>
                <Accordion head={
                  <span className="flex items-center gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{w.name}</span>
                      <span className="block text-sm leading-snug text-muted-foreground">{marketName[w.market]}{s.enter && w.blocked && !waits(w) && `. ${w.blocked}`}</span>
                    </span>
                    <Pips checks={s.checks} />
                    <span className="w-24 text-right sm:w-28"><span className="block truncate text-sm font-semibold tabular-nums">{price(px, w.currency)}</span>{w.change1d !== null && <span className={cn('block text-sm tabular-nums', tone(w.change1d))}>{pct(w.change1d)}</span>}</span>
                  </span>
                }>
                  <div className="grid gap-4 pb-4 sm:grid-cols-[1fr_180px]">
                    <div className="space-y-4">
                      {w.signals.map((g) => (
                        <div key={g.strategy}>
                          <p className="text-sm font-semibold">{strategyCopy[g.strategy].name}</p>
                          <ul className="mt-1.5 space-y-1.5 text-sm">
                            {g.checks.map((c) => (
                              <li key={c.label} className="flex items-start gap-2">
                                {c.ok ? <Check aria-label="Cumple" className="mt-0.5 size-4 shrink-0 text-up" /> : <X aria-label="No cumple" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                                <span className="flex-1">{c.label}</span><span className="text-muted-foreground tabular-nums">{c.detail}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                    {w.spark.length > 5 && <div><p className="mb-1 text-xs text-muted-foreground">Últimos {w.spark.length} días</p><Sparkline data={w.spark} label={`Precio de ${w.name}`} height={64} showDelta={false} variant="area" color="var(--primary)" formatValue={(v) => price(v, w.currency)} /></div>}
                    <button type="button" onClick={() => onBuy(w)} className="press h-11 rounded-xl bg-muted text-sm font-semibold text-primary sm:col-span-2">Comprar {w.name}</button>
                  </div>
                </Accordion>
              </li>
            )
          })}
        </ul>
        </div>)}
        {list.length > 8 && <button type="button" onClick={() => setAll(!all)} className="press mt-3 h-11 w-full rounded-xl bg-muted text-sm font-semibold">{all ? 'Ver menos' : `Ver las ${list.length}`}</button>}
      </section>

      <div className="min-w-0 space-y-4 sm:space-y-5">
        <CoinCheck dark={dark} onBuy={onBuy} />
        <section className="panel p-5 sm:p-6" aria-labelledby="noticias">
          <h2 id="noticias" className="text-base font-semibold">Noticias de lo que vigila</h2>
          <p className="mt-1 text-sm text-muted-foreground">Una noticia nunca provoca una compra. Las de fraude o robo la frenan 24 horas.</p>
          <ul className="mt-3 divide-y">
            {snap.news.slice(0, 6).map((n) => (
              <li key={n.id} className="py-3">
                <a href={n.url} target="_blank" rel="noreferrer" className="text-sm leading-snug font-medium underline-offset-4 hover:underline">{n.title}</a>
                <p className="mt-1 text-xs text-muted-foreground">{n.source} · {ago(n.t, now)}{n.alert && <span className="font-semibold text-down"> · Frena compras</span>}</p>
              </li>
            ))}
            {!snap.news.length && <li className="py-3 text-sm text-muted-foreground">Sin noticias recientes.</li>}
          </ul>
        </section>
      </div>
    </div>
  )
}

function Pips({ checks }: { checks: { ok: boolean }[] }) {
  const n = checks.filter((c) => c.ok).length
  return (
    <span role="img" aria-label={`${n} de ${checks.length} condiciones`} className="flex shrink-0 gap-1">
      {checks.map((c, i) => <span key={i} className={cn('h-4 w-1.5 rounded-full', i >= n ? 'bg-border-strong' : n === checks.length ? 'bg-primary' : 'bg-muted-foreground')} />)}
    </span>
  )
}

function CoinCheck({ dark, onBuy }: { dark: boolean; onBuy: (i: Instrument) => void }) {
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<{ q: string; d: DexPair | null } | { error: string } | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const term = q.trim()
    if (!term || busy) return
    setBusy(true); setRes(null)
    try { setRes({ q: term, d: (await search(term))[0] ?? null }) } catch { setRes({ error: 'No se pudo consultar. Intenta de nuevo en un minuto.' }) }
    setBusy(false)
  }
  const d = res && 'd' in res ? res.d : null
  const checks = d ? [
    [d.ageDays >= MIN_AGE_DAYS, 'Tiene al menos 7 días', `${Math.floor(d.ageDays).toLocaleString('es-MX')} días`],
    [d.liquidityUsd >= MIN_LIQUIDITY, 'Hay dinero para comprar y vender', `${Math.round(d.liquidityUsd).toLocaleString('es-MX')} USD`],
    [d.sells24h >= 50 && d.sells24h >= d.buys24h * 0.3, 'La gente está pudiendo vender', `${d.sells24h.toLocaleString('es-MX')} ventas`],
    [d.change24h <= 0.6, 'No subió demasiado hoy', pct(d.change24h)],
  ] as const : []
  return (
    <section className="panel p-5 sm:p-6" aria-labelledby="revisar">
      <h2 id="revisar" className="text-base font-semibold">Revisar una moneda</h2>
      <p className="mt-1 text-sm text-muted-foreground">¿Viste una en un grupo? Escribe su nombre o su dirección antes de creerle a nadie.</p>
      <form onSubmit={submit} className="mt-4">
        <BorderBeam size="line" active={busy} theme={dark ? 'dark' : 'light'}>
          <div className="flex h-12 items-center gap-2 rounded-xl border bg-background pr-1.5 pl-3.5 focus-within:border-primary">
            {busy ? <ThinkingOrb state="searching" size={20} /> : <Search aria-hidden className="size-4 text-muted-foreground" />}
            <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Nombre o dirección de la moneda" placeholder="BONK" maxLength={80} autoComplete="off" autoCapitalize="off" spellCheck={false} className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
            <button disabled={!q.trim() || busy} className="press h-9 rounded-lg bg-primary px-3.5 text-sm font-semibold text-primary-foreground disabled:opacity-45">Revisar</button>
          </div>
        </BorderBeam>
      </form>
      <div aria-live="polite">
        {res && 'error' in res && <p className="mt-4 text-sm text-down">{res.error}</p>}
        {res && 'd' in res && !d && <p className="mt-4 text-sm text-muted-foreground">No encontré «{res.q}». Prueba con la dirección de la moneda.</p>}
        {d && (
          <div className="mt-5">
            <div className="flex items-baseline justify-between gap-3"><p className="truncate font-semibold">{d.symbol} <span className="font-normal text-muted-foreground">en {d.chain}</span></p><p className="text-sm font-semibold tabular-nums">{price(d.price, 'USD')}</p></div>
            <p className="mt-1 truncate font-mono text-xs text-muted-foreground" title={d.token}>{d.token}</p>
            <ul className="mt-3 space-y-2 text-sm">
              {checks.map(([ok, label, detail]) => <li key={label} className="flex items-start gap-2">{ok ? <Check aria-label="Bien" className="mt-0.5 size-4 shrink-0 text-up" /> : <X aria-label="Mal" className="mt-0.5 size-4 shrink-0 text-down" />}<span className="flex-1">{label}</span><span className="text-muted-foreground tabular-nums">{detail}</span></li>)}
            </ul>
            <p className="mt-4 rounded-xl bg-muted p-3 text-sm">{passesFilters(d) && d.change24h <= 0.6 ? 'Pasa los filtros básicos. Eso no significa que vaya a subir.' : 'No pasa los filtros: el bot no la compraría.'} Puede haber copias con el mismo nombre; esta es la que más gente compra y vende hoy. Compara la dirección.</p>
            <button type="button" onClick={() => onBuy({ symbol: `${d.symbol}@${d.chain}:${d.pair}`, name: d.symbol, market: 'dex', currency: 'USD' })} className="press mt-3 h-11 w-full rounded-xl bg-muted text-sm font-semibold text-primary">Comprar {d.symbol} de todos modos</button>
          </div>
        )}
      </div>
    </section>
  )
}
