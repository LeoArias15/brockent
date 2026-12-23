import { describe, expect, it } from 'vitest'
import { priorMax, sma } from '../bot/indicators.ts'
import { breakoutSignal, memeEnter, memeExit, momentumSignal, trendSignal } from '../bot/strategies.ts'
import { DAY, HOUR, bars } from './helpers.ts'

const up = (n: number, k = 0.003) => Array.from({ length: n }, (_, i) => 100 * (1 + k) ** i)

describe('indicadores', () => {
  it('promedio y máximo anterior', () => {
    expect(sma([1, 2, 3, 4], 2)).toEqual([NaN, 1.5, 2.5, 3.5])
    expect(priorMax([5, 1, 9, 2], 2)).toEqual([NaN, NaN, 5, 9])
  })
  it('el máximo anterior coincide con el cálculo directo', () => {
    const x = Array.from({ length: 300 }, (_, i) => Math.sin(i * 1.7) * 50 + (i % 13))
    priorMax(x, 20).forEach((v, i) => { if (i >= 20) expect(v).toBe(Math.max(...x.slice(i - 20, i))) })
  })
})

describe('señales', () => {
  const end = Date.UTC(2026, 5, 20)
  it('tendencia: compra en subida, no en caída ni sin historia', () => {
    expect(trendSignal(bars(up(250), end, DAY)).enter).toBe(true)
    expect(trendSignal(bars(up(250).reverse(), end, DAY)).enter).toBe(false)
    expect(trendSignal(bars(up(150), end, DAY)).enter).toBe(false)
  })
  it('impulso: exige un año de historia y que siga arriba de su promedio hoy', () => {
    expect(momentumSignal(bars(up(400), end, DAY)).enter).toBe(true)
    expect(momentumSignal(bars(up(200), end, DAY)).enter).toBe(false)
    const crash = up(400); crash.fill(50, 398)
    expect(momentumSignal(bars(crash, end, DAY)).enter).toBe(false)
  })
  it('ruptura: necesita máximo nuevo y el doble de volumen', () => {
    const b = bars(new Array(600).fill(100), end, HOUR)
    b[599] = { ...b[599], c: 105, h: 105 }
    expect(breakoutSignal(b).enter).toBe(false)
    for (let i = 576; i < 600; i++) b[i] = { ...b[i], v: 250 }
    expect(breakoutSignal(b).enter).toBe(true)
  })
  it('memecoin: límites de entrada', () => {
    const m = { change24h: 0.3, volume24h: 300, avgDailyVolume20d: 100, spread: 0.001, historyDays: 30 }
    expect(memeEnter(m)).toBe(true)
    expect(memeEnter({ ...m, change24h: 0.19 })).toBe(false)
    expect(memeEnter({ ...m, change24h: 0.7 })).toBe(false)
    expect(memeEnter({ ...m, volume24h: 299 })).toBe(false)
    expect(memeEnter({ ...m, spread: 0.006 })).toBe(false)
  })
  it('memecoin: orden de salida', () => {
    const p = { price: 1, entry: 1, peak: 1, heldMs: 0, halfSold: false }
    expect(memeExit(p)).toBeNull()
    expect(memeExit({ ...p, price: 2, peak: 2 })?.part).toBe('mitad')
    expect(memeExit({ ...p, price: 2, peak: 2, halfSold: true })).toBeNull()
    expect(memeExit({ ...p, price: 2, peak: 3 })?.part).toBe('todo')
    expect(memeExit({ ...p, price: 2, peak: 2, heldMs: 72 * HOUR })?.part).toBe('todo')
  })
})
