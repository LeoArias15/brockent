import { describe, expect, it } from 'vitest'
import { buy, equityOf, orderCost, room, sell } from '../bot/broker.ts'
import { fx, wallet } from './helpers.ts'

const order = { symbol: 'BTCUSDT', name: 'Bitcoin', market: 'crypto' as const, currency: 'USDT', strategy: 'tendencia' as const, reason: 'x', now: 1, fx }

describe('costos', () => {
  it('aplica los mínimos y topes de cada bolsa', () => {
    expect(orderCost('MX', 'compra', 3000, 10, fx)).toBe(60)
    expect(orderCost('MX', 'compra', 100_000, 10, fx)).toBe(100)
    // 0.35 USD = 7 MXN, pero nunca más de 1% de la orden
    expect(orderCost('US', 'compra', 3000, 1, fx)).toBe(7)
    expect(orderCost('US', 'compra', 200, 1, fx)).toBe(2)
    // Londres cobra 0.5% de impuesto solo al comprar
    expect(orderCost('UK', 'compra', 3000, 1, fx)).toBe(25 + 15)
    expect(orderCost('UK', 'venta', 3000, 1, fx)).toBe(25)
  })
})

describe('cartera', () => {
  it('nunca gasta más que el presupuesto, comisiones incluidas', () => {
    for (const market of ['MX', 'US', 'UK', 'AE', 'crypto', 'memecoins'] as const) {
      const p = wallet()
      const t = buy(p, { ...order, market, currency: { MX: 'MXN', US: 'USD', UK: 'GBP', AE: 'AED', crypto: 'USDT', memecoins: 'USDT' }[market], price: 7, budgetMXN: 3000 })
      expect(t.grossMXN + t.costsMXN).toBeLessThanOrEqual(3000 + 1e-6)
      expect(t.grossMXN + t.costsMXN).toBeGreaterThan(2999)
      expect(p.cash).toBeCloseTo(7000, 0)
    }
  })

  it('comprar y vender al mismo precio pierde exactamente los costos', () => {
    const p = wallet()
    buy(p, { ...order, price: 100, budgetMXN: 1000 })
    const t = sell(p, p.positions[0], { price: 100, reason: 'x', now: 2, fx, cooldownMs: 0 })
    expect(t.pnlMXN).toBeLessThan(0)
    expect(p.cash).toBeCloseTo(10_000 + t.pnlMXN!, 6)
    expect(p.positions).toHaveLength(0)
    expect(equityOf(p)).toBeCloseTo(p.cash)
  })

  it('vender la mitad reparte el costo y conserva el resto', () => {
    const p = wallet()
    buy(p, { ...order, price: 100, budgetMXN: 1000 })
    const q = p.positions[0].qty
    const t = sell(p, p.positions[0], { price: 200, fraction: 0.5, reason: 'x', now: 2, fx, cooldownMs: 9 })
    expect(p.positions[0].qty).toBeCloseTo(q / 2)
    expect(p.positions[0].costMXN).toBeCloseTo(500)
    expect(p.positions[0].halfSold).toBe(true)
    expect(t.pnlPct).toBeGreaterThan(0.99)
    expect(p.cooldowns).toEqual({})
  })

  it('respeta los límites por tipo y por bolsa', () => {
    const p = wallet()
    buy(p, { ...order, symbol: 'A', market: 'US', currency: 'USD', price: 10, budgetMXN: 3000 })
    expect(room(p, 'US', 'B')).toHaveProperty('blocked')
    expect(room(p, 'UK', 'B')).toEqual({ budget: 1500 })
    buy(p, { ...order, symbol: 'B', market: 'UK', currency: 'GBP', price: 10, budgetMXN: 3000 })
    // Dos compras del límite anterior, de 3,000, dejan lugar para otras dos
    expect(room(p, 'MX', 'C')).toEqual({ budget: 1500 })
    buy(p, { ...order, symbol: 'C', market: 'MX', currency: 'MXN', price: 10, budgetMXN: 1500 })
    buy(p, { ...order, symbol: 'E', market: 'AE', currency: 'AED', price: 10, budgetMXN: 500 })
    expect(room(p, 'MX', 'F')).toHaveProperty('blocked')
    expect(room(p, 'crypto', 'A')).toHaveProperty('blocked')
    expect(room(p, 'crypto', 'D')).toEqual({ budget: 1000 })
  })

  it('no inventa un tipo de cambio que falta', () => {
    expect(() => buy(wallet(), { ...order, currency: 'JPY', price: 1, budgetMXN: 100 })).toThrow(/tipo de cambio/)
  })
})
