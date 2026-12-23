import { describe, expect, it, vi } from 'vitest'
import { Telegram, answer, coinText, tradeText } from '../bot/telegram.ts'
import { tick } from '../bot/engine.ts'
import { fakeSources } from './helpers.ts'

const now = Date.UTC(2026, 5, 17, 3)
const base = () => tick(null, null, fakeSources(), now)
const fakeApi = () => vi.fn(async (_u: any, _o: any) => new Response(JSON.stringify({ ok: true, result: [] })))
const update = (id: number, text: string) => ({ update_id: 1, message: { text, chat: { id, type: 'private' } } })

describe('Telegram', () => {
  it('todos los botones del menú responden', async () => {
    const { state, snapshot } = await base()
    const { keyboard } = await answer('/start', state, snapshot)
    for (const b of keyboard!.flat()) {
      if ('url' in b) { expect(b.url).toMatch(/^https:/); continue }
      const r = await answer(b.callback_data, state, snapshot)
      expect(r.text).not.toMatch(/No entendí|undefined|NaN/)
      expect(r.keyboard).toBeTruthy()
    }
  })
  it('pausa y reanuda', async () => {
    const { state, snapshot } = await base()
    await answer('pausar', state, snapshot); expect(state.paused).toBe(true)
    await answer('reanudar', state, snapshot); expect(state.paused).toBe(false)
  })
  it('ignora a cualquiera que no sea el dueño', async () => {
    const { state, snapshot } = await base()
    const api = fakeApi(), tg = new Telegram('T', '42', api as any)
    await tg.handle(update(7, 'pausar'), state, snapshot)
    expect(api).not.toHaveBeenCalled(); expect(state.paused).toBe(false)
    await tg.handle(update(42, 'pausar'), state, snapshot)
    expect(api).toHaveBeenCalledOnce(); expect(state.paused).toBe(true)
  })
  it('los errores no revelan el token', async () => {
    const tg = new Telegram('SECRETO', '42', (async () => { throw new Error('https://api.telegram.org/botSECRETO') }) as any)
    await expect(tg.send({ text: 'x' })).rejects.toThrow(/^(?!.*SECRETO).*$/)
  })
  it('escapa nombres de monedas ajenas', async () => {
    const { state } = await base()
    const t = { name: '<a href="x">', side: 'compra', grossMXN: 1, costsMXN: 1, reason: '<b>' } as any
    expect(tradeText(t, state.portfolios[0])).not.toMatch(/<a href/)
    expect(coinText('<i>', undefined)).toContain('&lt;i&gt;')
  })
  it('manda un solo resumen al día, después de las 8 de la noche', async () => {
    const { state, snapshot } = await base()
    const api = fakeApi(), tg = new Telegram('T', '42', api as any)
    await tg.dailySummary(state, snapshot, Date.UTC(2026, 5, 18, 1)); expect(api).toHaveBeenCalledTimes(0)
    await tg.dailySummary(state, snapshot, Date.UTC(2026, 5, 18, 2, 5)); expect(api).toHaveBeenCalledTimes(1)
    await tg.dailySummary(state, snapshot, Date.UTC(2026, 5, 18, 3)); expect(api).toHaveBeenCalledTimes(1)
  })
})
