import { Check, Palette } from 'lucide-react'
import { useState } from 'react'
import { Drawer } from '@/components/motion/drawer'
import { estilos, type Estilo } from '@/lib/theme'
import { cn } from '@/lib/utils'

export function StylePicker({ value, onChange }: { value: Estilo; onChange: (e: Estilo) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-label="Cambiar colores" onClick={() => setOpen(true)} className="press grid size-10 place-items-center rounded-xl hover:bg-muted"><Palette aria-hidden className="size-4.5" /></button>
      <Drawer open={open} onOpenChange={setOpen} ariaLabel="Colores de la página" labels={{ close: 'Cerrar' }} className="safe-drawer w-full max-w-sm overflow-y-auto bg-card p-6">
        <h2 className="text-2xl font-bold tracking-tight">Colores</h2>
        <p className="mt-1 text-sm text-muted-foreground">Toca uno y la página cambia al momento.</p>
        <div className="mt-5 grid gap-3" role="radiogroup" aria-label="Estilo">
          {estilos.map((e) => (
            <button key={e.id} type="button" role="radio" aria-checked={value === e.id} onClick={() => onChange(e.id)} className={cn('press flex items-center gap-4 rounded-2xl border p-3 text-left', value === e.id && 'border-primary')}>
              <span data-estilo={e.id} aria-hidden className="flex h-16 w-24 shrink-0 flex-col justify-between rounded-xl border bg-background p-2">
                <span className="h-1.5 w-10 rounded-full bg-foreground" />
                <svg viewBox="0 0 80 24" className="w-full"><path d="M2 20 20 13l14 5L54 7l10 4L78 3" fill="none" stroke="var(--line)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>
                <span className="h-1.5 w-6 rounded-full bg-primary" />
              </span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{e.name}</span><span className="block text-sm text-muted-foreground">{e.note}</span></span>
              {value === e.id && <Check aria-hidden className="size-5 text-primary" />}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => setOpen(false)} className="press mt-6 h-11 w-full rounded-xl bg-muted font-semibold">Listo</button>
      </Drawer>
    </>
  )
}
