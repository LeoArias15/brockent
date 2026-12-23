import { cn } from '@/lib/utils'

/** Gráfica mínima para listas: solo la forma del precio en los últimos dos meses. */
export function Mini({ data, className }: { data: number[]; className?: string }) {
  if (data.length < 6) return null
  const lo = Math.min(...data), span = Math.max(...data) - lo || 1
  const d = data.map((v, i) => `${i ? 'L' : 'M'}${((i / (data.length - 1)) * 60).toFixed(1)} ${(22 - ((v - lo) / span) * 20).toFixed(1)}`).join('')
  return (
    <svg viewBox="0 0 60 24" preserveAspectRatio="none" aria-hidden className={cn('h-6 w-13 shrink-0 overflow-visible text-muted-foreground', className)}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}
