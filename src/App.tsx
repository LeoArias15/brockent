import { ChartNoAxesCombined, House, Radar, Send } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { ThinkingOrb } from 'thinking-orbs'
import { Spotlight } from '@/components/aceternity/spotlight'
import { AnimatedBackground } from '@/components/motion-primitives/animated-background'
import { TextShimmer } from '@/components/motion-primitives/text-shimmer'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TELEGRAM_URL } from '@/lib/copy'
import { useBot, useLivePrices, useNow, useWallet } from '@/lib/data'
import { ago } from '@/lib/format'
import { useEstilo } from '@/lib/theme'
import { cn } from '@/lib/utils'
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
  const { data, failed } = useBot()
  const now = useNow()
  const estilo = useEstilo()
  const reduce = useReducedMotion()
  const [tab, setTab] = useState<Tab>(fromHash)
  useEffect(() => { const f = () => setTab(fromHash()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const go = (t: Tab) => { location.hash = t; scrollTo({ top: 0 }) }
  const symbols = useMemo(() => (data?.snapshot.watch ?? []).filter((w) => ['crypto', 'memecoins', 'fx'].includes(w.market)).map((w) => w.symbol).sort(), [data])
  const live = useLivePrices(symbols)
  const w = useWallet(data, live)
  const snap = data?.snapshot
  const late = snap ? now - snap.updatedAt > 20 * 60_000 : false

  return (
    <>
    <div aria-hidden className="glow pointer-events-none absolute inset-x-0 top-0 -z-10 h-[640px] overflow-hidden">
      {estilo.dark && <Spotlight className="-top-40 left-0 max-sm:hidden md:-top-20 md:left-40" fill="var(--primary)" />}
    </div>
    <div className="mx-auto min-h-dvh max-w-6xl pt-[env(safe-area-inset-top)] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(7rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] sm:px-6 sm:pb-12">
      <header className="flex h-18 items-center gap-3">
        <a href="#inicio" className="flex items-center gap-2.5 text-lg font-bold tracking-tight"><Logo />Brockent</a>
        <div className="mx-auto max-sm:hidden"><SegmentedControl<Tab> aria-label="Secciones" value={tab} onChange={go} options={tabs.map(({ value, label, Icon }) => ({ value, label, icon: <Icon /> }))} /></div>
        <div className="flex items-center gap-1 max-sm:ml-auto">
          <a href={TELEGRAM_URL} target="_blank" rel="noreferrer" className="press flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-semibold hover:bg-muted"><Send aria-hidden className="size-4" /><span className="max-md:sr-only">Telegram</span></a>
          <StylePicker value={estilo.id} onChange={estilo.setId} />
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
              {tab === 'inicio' && <Home w={w} snap={snap} now={now} />}
              {tab === 'vigila' && <Opportunities dark={estilo.dark} snap={snap} live={live} now={now} held={new Set(w.p.positions.map((x) => x.symbol))} />}
              {tab === 'reglas' && <Strategies big={data!.state.portfolios[1]} />}
            </motion.div>
          </AnimatePresence>
        )}
      </main>

      <footer className="mt-8 px-1 text-xs text-muted-foreground">Dinero ficticio con precios reales; los de las bolsas pueden traer hasta 20 minutos de retraso. No es asesoría financiera.</footer>

      <nav aria-label="Secciones" className="glass-strong fixed inset-x-0 bottom-0 z-40 grid grid-cols-3 border-t pb-[env(safe-area-inset-bottom)] sm:hidden">
        <AnimatedBackground defaultValue={tab} onValueChange={(v) => v && go(v as Tab)} className="inset-x-5 inset-y-1.5 rounded-2xl bg-primary/14" transition={{ type: 'spring', bounce: 0.15, duration: 0.45 }}>
          {tabs.map(({ value, label, Icon }) => (
            <button key={value} data-id={value} type="button" aria-current={tab === value ? 'page' : undefined} className={cn('h-16 w-full items-center justify-center text-xs font-semibold', tab === value ? 'text-primary' : 'text-muted-foreground')}>
              <span className="flex flex-col items-center gap-1"><Icon aria-hidden className="size-5" />{label}</span>
            </button>
          ))}
        </AnimatedBackground>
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

const Logo = () => (
  <svg viewBox="0 0 64 64" aria-hidden className="size-8"><rect width="64" height="64" rx="15" fill="var(--muted)" /><path d="M13 44 26 31l9 8 14-17" fill="none" stroke="var(--primary)" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" /><circle cx="49" cy="21" r="6.5" fill="var(--accent)" /></svg>
)
