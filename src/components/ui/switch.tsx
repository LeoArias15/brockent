import { motion, useReducedMotion } from 'motion/react'
import { cn } from '@/lib/utils'

/** Interruptor con las proporciones de iOS. */
export function Switch({ on, onChange, disabled, ...aria }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean; 'aria-labelledby'?: string; 'aria-describedby'?: string }) {
  const still = useReducedMotion()
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} {...aria}
      className={cn('relative flex h-8 w-13 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 after:absolute after:-inset-2', on ? 'justify-end bg-primary' : 'justify-start bg-border-strong')}>
      <motion.span layout={!still} transition={{ type: 'spring', stiffness: 600, damping: 38 }} className="size-7 rounded-full bg-white shadow-sm" />
    </button>
  )
}
