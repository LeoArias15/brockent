import { reservedMXN } from '../bot/orders.ts'
import { ChartNoAxesCombined, House, Radar, Send } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { ThinkingOrb } from 'thinking-orbs'
import { GlassLens } from '@/components/liquid-glass/glass-lens'
import { TextShimmer } from '@/components/motion-primitives/text-shimmer'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TELEGRAM_URL } from '@/lib/copy'
import { useBot, useLivePrices, useNow, useWallet } from '@/lib/data'
import { ago } from '@/lib/format'
import { useApariencia } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { BuySheet, type Buying } from '@/parts/Trading'
import { Ticker } from '@/parts/Ticker'
import { StylePicker } from '@/parts/StylePicker'
import { Home } from '@/views/Home'
import { Opportunities } from '@/views/Opportunities'
import { Strategies } from '@/views/Strategies'

const tabs = [
  { value: 'inicio', label: 'Inicio', Icon: House }, { value: 'vigila', label: 'Vigila', Icon: Radar }, { value: 'reglas', label: 'Reglas', Icon: ChartNoAxesCombined },
] as const
type Tab = (typeof tabs)[number]['value']
const fromHash = (): Tab => tabs.find((t) => `#${t.value}` === location.hash)?.value ?? 'inicio'

export function App() {
  const { data, failed, save } = useBot()
  const now = useNow()
  const apariencia = useApariencia()
  const reduce = useReducedMotion()
  const [tab, setTab] = useState<Tab>(fromHash)
  useEffect(() => { const f = () => setTab(fromHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const [buying, setBuying] = useState<Buying | null>(null)
  const go = (t: Tab) => { location.hash = t; scrollTo({ top: 0 }) }
  const symbols = useMemo(() => (data?.snapshot.watch ?? []).filter((w) => ['crypto', 'memecoins', 'fx'].includes(w.market)).map((w) => w.symbol).sort(), [data])
  const live = useLivePrices(symbols)
  const w = useWallet(data, live)
  const snap = data?.snapshot
  const late = snap ? now - snap.updatedAt > 20 * 60_000 : false

  return (
    <>
    <div className="mx-auto min-h-dvh max-w-6xl pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(7rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:px-6 sm:pb-12">
      <header className="sticky top-0 z-30 -mx-4 bg-background/80 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl backdrop-saturate-150 sm:-mx-6 sm:px-6">
        <div className="flex h-14 items-center gap-3 sm:h-16">
        <a href="#inicio" className="flex items-center gap-2 text-lg font-bold tracking-tight"><Logo />Brockent</a>
        <div className="mx-auto max-sm:hidden"><SegmentedControl<Tab> aria-label="Secciones" value={tab} onChange={go} options={tabs.map(({ value, label, Icon }) => ({ value, label, icon: <Icon /> }))} /></div>
        <div className="flex items-center gap-1 max-sm:ml-auto">
          <a href={TELEGRAM_URL} target="_blank" rel="noreferrer" className="press flex h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-primary hover:bg-muted"><Send aria-hidden className="size-4" /><span className="max-md:sr-only">Telegram</span></a>
          <StylePicker value={apariencia.id} onChange={apariencia.setId} />
        </div>
        </div>
      </header>

      {snap && (
        <div className="mb-3 flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1 px-1 text-sm text-muted-foreground" role="status">
          {late || failed ? <span aria-hidden className="size-2 rounded-full bg-warning" /> : <ThinkingOrb state={snap.paused ? 'breathing' : 'working'} size={20} />}
          <span>{failed ? 'Sin conexión; estos son los últimos datos.' : late ? 'El bot lleva un rato sin reportarse.' : snap.paused ? 'Compras en pausa; sigue vigilando lo que tiene.' : 'Trabajando.'} Última revisión {ago(snap.updatedAt, now)}.</span>
          {snap.errors.length > 0 && <span className="text-warning">{snap.errors[0]}</span>}
        </div>
      )}

      {snap && <Ticker snap={snap} live={live} />}

      <main>
        {!w || !snap ? <Loading failed={failed} /> : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={tab} initial={reduce ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
              {tab === 'inicio' && <Home w={w} snap={snap} now={now} pending={data!.state.pending ?? []} onData={save} onBuy={() => setBuying({})} />}
              {tab === 'vigila' && <Opportunities onBuy={(inst) => setBuying({ inst })} dark={apariencia.dark} snap={snap} live={live} now={now} held={new Set(w.p.positions.map((x) => x.symbol))} />}
              {tab === 'reglas' && <Strategies big={data!.state.portfolios[1]} />}
            </motion.div>
          </AnimatePresence>
        )}
      </main>

      {w && snap && <BuySheet buying={buying} onClose={() => setBuying(null)} snap={snap} live={live} cash={Math.max(0, w.p.cash - reservedMXN(data!.state))} now={now} onData={save} />}

      <footer className="mt-8 px-1 text-xs text-muted-foreground">Dinero ficticio con precios reales; los de las bolsas pueden traer hasta 20 minutos de retraso. No es asesoría financiera.</footer>

      <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-[calc(6rem+env(safe-area-inset-bottom))] bg-linear-to-t from-background to-transparent sm:hidden" />
      <nav className="fixed inset-x-0 bottom-[max(0.75rem,calc(env(safe-area-inset-bottom)-0.5rem))] z-40 mx-auto w-fit rounded-full shadow-[0_8px_30px_rgb(0_0_0/0.16)] sm:hidden">
        {/* La selección es un lente de vidrio: viaja, dobla lo que cruza y también se puede arrastrar. */}
        <div role="tablist" aria-label="Secciones" data-glass-host="" className="relative isolate flex rounded-full bg-card/72 p-1 ring-1 ring-border backdrop-blur-xl backdrop-saturate-180">
          <GlassLens value={tab} />
          {tabs.map(({ value, label, Icon }) => (
            <button key={value} type="button" role="tab" aria-selected={tab === value} onClick={() => go(value)} className={cn('relative flex h-13 w-24 items-center justify-center rounded-full text-[11px] font-semibold select-none', tab === value ? 'text-primary' : 'text-foreground/75')}>
              {tab === value && <span aria-hidden data-glass-highlight="" className="absolute inset-0 rounded-full bg-glass [[data-glass-moving]_&]:opacity-0" />}
              <span className="relative z-20 flex flex-col items-center gap-0.5"><Icon aria-hidden className="size-6" />{label}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
    </>
  )
}

function Loading({ failed }: { failed: boolean }) {
  return (
    <div className="panel grid min-h-96 place-items-center p-8 text-center">
      <div>
        <div className="mx-auto w-fit">{!failed && <ThinkingOrb state="connecting" size={64} />}</div>
        {failed ? <p className="mt-4 font-semibold">No se pudo conectar con el bot</p> : <TextShimmer className="mt-4 font-semibold">Conectando con el bot</TextShimmer>}
        {failed && <p className="mt-1 text-sm text-muted-foreground">Revisa tu internet. La página lo intenta de nuevo cada 45 segundos.</p>}
      </div>
    </div>
  )
}

/** La B de Brockent, cortada por una gráfica que sube. El mismo dibujo está en public/icon.svg. */
const Logo = () => (
  <svg viewBox="120 88 290 336" aria-hidden className="h-7 w-auto text-primary">
    <mask id="marca"><rect width="512" height="512" fill="#fff" /><path d="M70 382L190 268l62 54L440 158" fill="none" stroke="#000" strokeWidth="32" strokeLinejoin="round" /></mask>
    <path mask="url(#marca)" fill="currentColor" d="M152 96h126c64 0 104 34 104 86 0 32-16 56-42 70 38 13 62 43 62 82 0 54-44 82-110 82H152a24 24 0 0 1-24-24V120a24 24 0 0 1 24-24z" />
  </svg>
)
