import type { BacktestReport, BacktestResult, Portfolio } from '../../shared/types.ts'
import report from '../../data/backtest.json'
import { Chip } from '@/components/base/badges/chip'
import { strategyCopy } from '@/lib/copy'
import { money0, monthYear, pct, tone } from '@/lib/format'
import { cn } from '@/lib/utils'
import { Accordion } from '@/parts/Accordion'
import { VersusChart } from '@/parts/EquityChart'

const results = (report as unknown as BacktestReport).results

function verdict(r: BacktestResult): { text: string; color: 'lime' | 'blue' | 'rose' } {
  if (r.passed) return { text: 'Ganó más que mantener', color: 'lime' }
  if (r.starts.medianPct > 0) return { text: 'Ganó menos que mantener', color: 'blue' }
  return r.starts.medianPct > r.starts.medianBenchmarkPct ? { text: 'Perdió menos que mantener', color: 'blue' } : { text: 'Perdió', color: 'rose' }
}

export function Strategies({ big }: { big: Portfolio | undefined }) {
  const bigValue = big ? big.cash + big.positions.reduce((s, x) => s + x.valueMXN, 0) : 0
  return (
    <div className="space-y-4 sm:space-y-5">
      <header className="max-w-2xl px-1 py-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">¿Funcionan sus reglas?</h1>
        <p className="mt-2 text-muted-foreground">Probamos cada regla con precios de años anteriores, pagando comisiones, y la comparamos con comprar lo mismo y no hacer nada. El pasado no garantiza lo que viene.</p>
      </header>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        {results.filter((r) => r.active).map((r) => {
          const v = verdict(r)
          return (
            <article key={r.id} className="panel min-w-0 p-5 sm:p-6">
              <Chip color={v.color} className="rounded-lg text-[13px] font-semibold">{v.text}</Chip>
              <h2 className="mt-3 text-lg font-semibold">{r.label}</h2>
              <p className="text-sm text-muted-foreground">{r.universe}, revisión {r.timeframe}</p>
              <p className="mt-3 text-sm lg:min-h-10">{strategyCopy[r.strategy].buys}</p>
              <dl className="mt-5 grid grid-cols-2 gap-4">
                <div><dt className="flex items-center gap-1.5 text-sm text-muted-foreground"><span aria-hidden className="h-0.5 w-3 rounded-full bg-(--line)" />Bot</dt><dd className={cn('text-3xl font-bold tracking-tight tabular-nums', tone(r.starts.medianPct))}>{pct(r.starts.medianPct, 0)}</dd></div>
                <div><dt className="flex items-center gap-1.5 text-sm text-muted-foreground"><span aria-hidden className="h-0.5 w-3 rounded-full bg-[#8a94a3]" />Mantener</dt><dd className="text-3xl font-bold tracking-tight tabular-nums">{pct(r.starts.medianBenchmarkPct, 0)}</dd></div>
              </dl>
              <p className="mt-1 text-xs text-muted-foreground">Resultado típico de 12 fechas de inicio entre {monthYear(r.holdout.from)} y {monthYear(r.holdout.to)}.</p>
              <div className="mt-4 h-44"><VersusChart curve={r.holdout.curve} /></div>
              <p className="mt-2 text-xs text-muted-foreground">La gráfica es una sola de esas fechas: con {money0(r.capitalMXN)} desde {monthYear(r.holdout.from)}, el bot dio {pct(r.holdout.returnPct, 0)} y mantener {pct(r.holdout.benchmarkPct, 0)}.</p>
              <div className="mt-2 border-t">
                <Accordion head={<span className="text-sm font-semibold">Ver los detalles</span>}>
                  <dl className="space-y-2 pb-1 text-sm">
                    {([
                      ['Peor y mejor de las 12 fechas', `${pct(r.starts.minPct, 0)} a ${pct(r.starts.maxPct, 0)}`],
                      ['Veces que superó a mantener', `${r.starts.beat} de ${r.starts.runs}`],
                      ['Mayor caída en el camino', `${(r.holdout.maxDrawdownPct * 100).toFixed(0)}%`],
                      ['Ventas con ganancia', r.holdout.winRatePct === null ? 'Sin ventas' : `${(r.holdout.winRatePct * 100).toFixed(0)}%`],
                      ['Operaciones', String(r.holdout.trades)], ['Comisiones', money0(r.holdout.costsMXN)],
                      ['Años anteriores, usados para diseñarla', pct(r.design.returnPct, 0)],
                    ] as const).map(([k, x]) => <div key={k} className="flex justify-between gap-4"><dt className="text-muted-foreground">{k}</dt><dd className="font-medium tabular-nums">{x}</dd></div>)}
                  </dl>
                  <p className="mt-3 text-sm"><span className="font-semibold">Cuándo vende: </span>{strategyCopy[r.strategy].sells}</p>
                  {r.notes.length > 0 && <ul className="mt-3 list-disc space-y-1 pb-3 pl-4 text-xs text-muted-foreground">{r.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
                </Accordion>
              </div>
            </article>
          )
        })}
      </div>
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        {results.filter((r) => !r.active).map((r) => (
          <section key={r.id} className="panel p-5 sm:p-6">
            <h2 className="text-base font-semibold">Regla descartada: {r.label.toLowerCase()} en acciones</h2>
            <p className="mt-2 text-sm text-muted-foreground">Dio {pct(r.starts.medianPct, 0)} en el resultado típico, contra {pct(r.starts.medianBenchmarkPct, 0)} de comprar y mantener. Operaba demasiado y las comisiones se comían la cartera, así que el bot ya no la usa.</p>
          </section>
        ))}
        {big && (
          <section className="panel p-5 sm:p-6">
            <h2 className="text-base font-semibold">¿Y si fueran 100,000 pesos?</h2>
            <p className="mt-2 text-sm text-muted-foreground">Una segunda cartera ficticia hace los mismos movimientos con diez veces más dinero. Hoy vale <span className="font-semibold text-foreground tabular-nums">{money0(bigValue)}</span> ({pct(bigValue / big.initialCash - 1, 2)}). Sirve para saber cuánto pesan las comisiones mínimas.</p>
          </section>
        )}
      </div>
    </div>
  )
}
