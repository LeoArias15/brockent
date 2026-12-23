import { CircleCheck, Circle, SunMoon } from 'lucide-react'
import { useState } from 'react'
import { Sheet } from '@/parts/Sheet'
import { apariencias, type Apariencia } from '@/lib/theme'

const Phone = ({ look }: { look: 'claro' | 'oscuro' }) => (
  <span data-muestra={look} className="flex h-full flex-1 flex-col gap-1.5 bg-background p-2">
    <span className="h-1.5 w-7 rounded-full bg-foreground" />
    <span className="grid flex-1 place-items-center rounded-lg bg-card p-1.5"><svg viewBox="0 0 40 24" className="w-full max-w-12"><path d="M2 20 12 12l8 5L38 4" fill="none" stroke="var(--up)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
    <span className="h-4 rounded-lg bg-card" />
  </span>
)

export function StylePicker({ value, onChange }: { value: Apariencia; onChange: (e: Apariencia) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-label="Apariencia" onClick={() => setOpen(true)} className="press grid size-10 place-items-center rounded-full text-primary hover:bg-muted"><SunMoon aria-hidden className="size-5" /></button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Apariencia">
        <h2 className="text-2xl font-bold tracking-tight">Apariencia</h2>
        <div className="mt-5 mb-3 grid grid-cols-3 gap-4" role="radiogroup" aria-label="Apariencia">
          {apariencias.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={value === a.id} onClick={() => onChange(a.id)} className="press flex flex-col items-center gap-2 rounded-2xl text-sm">
              <span aria-hidden className="flex h-32 w-full max-w-24 overflow-hidden rounded-2xl ring-1 ring-border-strong">
                {a.id !== 'oscuro' && <Phone look="claro" />}{a.id !== 'claro' && <Phone look="oscuro" />}
              </span>
              {a.name}
              {value === a.id ? <CircleCheck aria-hidden className="size-5.5 fill-primary text-card" /> : <Circle aria-hidden className="size-5.5 text-border-strong" />}
            </button>
          ))}
        </div>
      </Sheet>
    </>
  )
}
