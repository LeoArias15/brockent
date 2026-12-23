import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { Chip } from '@/components/base/badges/chip'
import { cn } from '@/lib/utils'

/** Subida o bajada: siempre flecha y signo, nunca solo color. */
export function Delta({ value, children, className }: { value: number; children: string; className?: string }) {
  const flat = Math.abs(value) < 0.00005
  const Icon = flat ? Minus : value > 0 ? ArrowUpRight : ArrowDownRight
  return (
    <Chip color={flat ? 'soft' : value > 0 ? 'lime' : 'rose'} className={cn('gap-0.5 rounded-lg text-sm font-semibold tabular-nums', className)}>
      <Icon aria-hidden className="size-3.5" strokeWidth={2.5} />{children}
    </Chip>
  )
}
