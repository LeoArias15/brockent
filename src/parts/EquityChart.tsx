import { useMemo } from 'react'
import { ReferenceLine } from 'recharts'
import { EvilAreaChart } from '@/components/evilcharts/charts/recharts-area-chart'
import type { ChartConfig } from '@/components/evilcharts/ui/recharts-chart'
import { clock, dayTime, money, money0, monthYear } from '@/lib/format'

// Como en Bolsa: verde si el periodo va ganando, rojo si va perdiendo.
const config = (up: boolean) => ({ v: { label: 'Cartera', colors: { light: [up ? 'var(--up)' : 'var(--down)'], dark: [up ? 'var(--up)' : 'var(--down)'] } } }) satisfies ChartConfig

export function EquityChart({ points, base, long }: { points: { t: number; v: number }[]; base: number; long: boolean }) {
  // Como máximo 240 puntos: más no se distinguen y harían lenta la página en el celular.
  const data = useMemo(() => {
    const step = Math.max(1, Math.ceil(points.length / 240))
    return points.filter((_, i) => i % step === 0 || i === points.length - 1)
  }, [points])
  const lo = Math.min(base, ...data.map((d) => d.v)), hi = Math.max(base, ...data.map((d) => d.v))
  // Marcas en números redondos: 1, 2 o 5 por su potencia de diez.
  const span = Math.max((hi - lo) * 1.2, base * 0.003), raw = span / 3, mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].find((m) => m * mag >= raw)! * mag
  const from = Math.floor((lo - span * 0.08) / step) * step, to = Math.ceil((hi + span * 0.08) / step) * step
  const ticks = Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step)
  return (
    <EvilAreaChart data={data} config={config(data.at(-1)!.v >= data[0].v)} curveType="monotone" className="h-full w-full" chartProps={{ margin: { top: 8, right: 0, bottom: 0, left: 0 } }}>
      <EvilAreaChart.Grid strokeDasharray="0" stroke="var(--border)" />
      <EvilAreaChart.YAxis domain={[from, to]} ticks={ticks} interval={0} orientation="right" width={62} tick={{ fill: 'var(--muted-foreground)' }} tickFormatter={(v: number) => money0(v)} />
      <EvilAreaChart.XAxis dataKey="t" tick={{ fill: 'var(--muted-foreground)' }} minTickGap={56} tickFormatter={(t: number) => (long ? dayTime(t).split(',')[0] : clock(t))} />
      <ReferenceLine y={base} stroke="var(--muted-foreground)" strokeOpacity={0.7} strokeDasharray="4 4" />
      <EvilAreaChart.Tooltip
        labelFormatter={(_, p) => dayTime(p?.[0]?.payload.t)}
        formatter={(v) => <span className="text-sm font-semibold tabular-nums">{money(Number(v))}</span>}
      />
      <EvilAreaChart.Area dataKey="v" variant="gradient" strokeVariant="solid" strokeWidth={2} />
    </EvilAreaChart>
  )
}

const vs = {
  s: { label: 'Bot', colors: { light: ['var(--primary)'], dark: ['var(--primary)'] } },
  b: { label: 'Comprar y mantener', colors: { light: ['#8a94a3'], dark: ['#7d899b'] } },
} satisfies ChartConfig

export function VersusChart({ curve }: { curve: { t: number; s: number; b: number }[] }) {
  return (
    <EvilAreaChart data={curve} config={vs} curveType="monotone" className="h-full w-full" chartProps={{ margin: { top: 8, right: 0, bottom: 0, left: 0 } }}>
      <EvilAreaChart.Grid strokeDasharray="0" stroke="var(--border)" />
      <EvilAreaChart.YAxis tickCount={4} orientation="right" width={62} tick={{ fill: 'var(--muted-foreground)' }} tickFormatter={(v: number) => money0(v)} />
      <EvilAreaChart.XAxis dataKey="t" tick={{ fill: 'var(--muted-foreground)' }} minTickGap={64} tickFormatter={(t: number) => monthYear(t)} />
      <EvilAreaChart.Tooltip
        labelFormatter={(_, p) => monthYear(p?.[0]?.payload.t)}
        formatter={(v, n) => (
          <span className="flex w-full items-center gap-2">
            <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: n === 's' ? 'var(--primary)' : '#8a94a3' }} />
            <span className="text-sm font-semibold tabular-nums">{money0(Number(v))}</span>
            <span className="text-muted-foreground">{n === 's' ? 'Bot' : 'Mantener'}</span>
          </span>
        )}
      />
      <EvilAreaChart.Area dataKey="b" variant="gradient" strokeVariant="solid" strokeWidth={1.5} />
      <EvilAreaChart.Area dataKey="s" variant="gradient" strokeVariant="solid" strokeWidth={2} />
    </EvilAreaChart>
  )
}
