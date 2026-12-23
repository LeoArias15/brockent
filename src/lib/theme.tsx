import { useEffect, useSyncExternalStore, useState } from 'react'

export const apariencias = [{ id: 'auto', name: 'Automático' }, { id: 'claro', name: 'Claro' }, { id: 'oscuro', name: 'Oscuro' }] as const
export type Apariencia = (typeof apariencias)[number]['id']

const media = matchMedia('(prefers-color-scheme: dark)')
const onSystem = (f: () => void) => { media.addEventListener('change', f); return () => media.removeEventListener('change', f) }

/** index.html aplica la apariencia guardada antes de pintar; en automático sigue al teléfono. */
export function useApariencia() {
  const [id, setId] = useState<Apariencia>(() => apariencias.find((a) => a.id === document.documentElement.dataset.apariencia)?.id ?? 'auto')
  const system = useSyncExternalStore(onSystem, () => media.matches)
  const dark = id === 'auto' ? system : id === 'oscuro'
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#f2f2f7')
    try { localStorage.setItem('brockent:apariencia', id) } catch { /* navegación privada */ }
  }, [id, dark])
  return { id, dark, setId }
}
