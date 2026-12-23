import { useEffect, useState } from 'react'

export const estilos = [
  { id: 'esmeralda', name: 'Oscuro esmeralda', note: 'Sobrio, con acento verde', dark: true, bar: '#08110e' },
  { id: 'claro', name: 'Claro y limpio', note: 'Blanco con acento azul', dark: false, bar: '#f2f4f8' },
  { id: 'neon', name: 'Cripto neón', note: 'Morado y cian', dark: true, bar: '#0b0818' },
  { id: 'dorado', name: 'Negro y dorado', note: 'Negro con acento oro', dark: true, bar: '#0a0a0a' },
] as const
export type Estilo = (typeof estilos)[number]['id']

/** index.html aplica el estilo guardado antes de pintar; aquí solo se cambia. */
export function useEstilo() {
  const [id, setId] = useState<Estilo>(() => estilos.find((e) => e.id === document.documentElement.dataset.estilo)?.id ?? 'esmeralda')
  const current = estilos.find((e) => e.id === id)!
  useEffect(() => {
    const root = document.documentElement
    root.dataset.estilo = id
    root.classList.toggle('dark', current.dark)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', current.bar)
    try { localStorage.setItem('brockent:estilo', id) } catch { /* navegación privada */ }
  }, [id, current])
  return { id, dark: current.dark, setId }
}
