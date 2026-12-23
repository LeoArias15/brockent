import { useSyncExternalStore, type ReactNode } from 'react'
import { BottomSheet } from '@/components/motion/bottom-sheet'
import { Drawer } from '@/components/motion/drawer'

const wide = matchMedia('(min-width: 640px)')
const onChange = (f: () => void) => { wide.addEventListener('change', f); return () => wide.removeEventListener('change', f) }

/** En el teléfono sube desde abajo y se cierra deslizando; en pantallas grandes entra por la derecha. */
export function Sheet({ open, onClose, label, children }: { open: boolean; onClose: () => void; label: string; children: ReactNode }) {
  const big = useSyncExternalStore(onChange, () => wide.matches)
  const change = (o: boolean) => { if (!o) onClose() }
  // El vidrio dibuja un poco fuera de su botón: se corta en el borde para que el panel solo se mueva hacia arriba y abajo.
  const body = <div className="-mx-4 min-h-full overflow-x-clip px-4 sm:-mx-6 sm:px-6">{children}</div>
  return big
    ? <Drawer open={open} onOpenChange={change} ariaLabel={label} labels={{ close: 'Cerrar' }} backdropClassName="backdrop-blur-none" className="w-full max-w-md overflow-y-auto border-0 bg-card p-6">{body}</Drawer>
    : <BottomSheet open={open} onOpenChange={change} snapPoints={['auto']} labels={{ label, close: 'Cerrar' }} className="rounded-t-[28px] border-0 bg-card pb-[env(safe-area-inset-bottom)]">{body}</BottomSheet>
}
