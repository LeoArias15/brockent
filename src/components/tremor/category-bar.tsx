// Tremor CategoryBar [v0.0.3], reducido: colores como clases del proyecto y sin etiquetas numéricas.
import { cx } from '@/utils/cx'

export function CategoryBar({ values, colors, marker, className, ...props }: { values: number[]; colors: string[]; marker: number; className?: string; 'aria-label': string }) {
  const max = values.reduce((s, v) => s + v, 0)
  const left = (Math.min(max, Math.max(0, marker)) / max) * 100
  return (
    <div role="img" className={cx(className)} {...props}>
      <div className="relative flex h-2 w-full items-center">
        <div className="flex h-full flex-1 items-center gap-0.5 overflow-hidden rounded-full">
          {values.map((v, i) => <div key={i} className={cx('h-full', colors[i], v <= 0 && 'hidden')} style={{ width: `${(v / max) * 100}%` }} />)}
        </div>
        <div className="absolute w-2 -translate-x-1/2 transform-gpu transition-all duration-300 ease-in-out" style={{ left: `${left}%` }}>
          <div className="mx-auto h-5 w-1.5 rounded-full bg-foreground ring-3 ring-card" />
        </div>
      </div>
    </div>
  )
}
