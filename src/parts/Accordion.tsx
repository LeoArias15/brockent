import { ChevronDown } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'

export function Accordion({ head, children }: { head: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="t-acc" data-open={open}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 rounded-xl py-3 text-left">
        <span className="min-w-0 flex-1">{head}</span>
        <span className="t-acc-chevron text-muted-foreground"><ChevronDown aria-hidden className="size-4" /></span>
      </button>
      <div id={id} className="t-acc-panel"><div className="t-acc-panel-inner">{children}</div></div>
    </div>
  )
}
