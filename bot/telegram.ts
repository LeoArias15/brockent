import type { BotState, OrderRequest, Portfolio, Position, Snapshot, Trade } from '../shared/types.ts'
import { pilotRule, sellLevels } from './autopilot.ts'
import { equityOf } from './broker.ts'
import { findByName, mine, OrderError, type OrderDone } from './orders.ts'
import { MIN_AGE_DAYS, MIN_LIQUIDITY, passesFilters, search, type DexPair } from './sources/dex.ts'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const money = (x: number) => `$${Math.abs(x).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const signed = (x: number) => `${x < 0 ? '-' : '+'}${money(x)}`
const pct = (x: number) => `${x < 0 ? '-' : '+'}${Math.abs(x * 100).toFixed(2)}%`
const when = (t: number) => new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(t)
export const cdmxDate = (t: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(t)
const cdmxHour = (t: number) => +new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', hour: 'numeric', hourCycle: 'h23' }).format(t)

const mainOf = (s: BotState): Portfolio => s.portfolios[0]

export interface Reply { text: string; keyboard?: Button[][] }
type Button = { text: string; callback_data: string } | { text: string; url: string }

export const PAGE_URL = 'https://brockent.vercel.app'

/** Lo que un mensaje puede hacer además de contestar. Sin esto, el bot solo informa. */
export interface Actions {
  order(o: OrderRequest): Promise<OrderDone>
  /** Código de un solo uso para operar desde la página. */
  code(): Promise<string>
  unlink(): Promise<void>
}

export const menu = (paused: boolean): Button[][] => [
  [{ text: '💼 Mi cartera', callback_data: 'cartera' }, { text: '📈 Resultados', callback_data: 'ganancias' }],
  [{ text: '🛒 Comprar', callback_data: 'comprar' }, { text: '💸 Vender', callback_data: 'vender' }],
  [{ text: '🤖 Piloto automático', callback_data: 'piloto' }],
  [{ text: '🧾 Movimientos', callback_data: 'movimientos' }, { text: '🕒 Mercados', callback_data: 'mercados' }],
  [{ text: '🔎 Revisar moneda', callback_data: 'revisar' }, { text: '☀️ Resumen', callback_data: 'resumen' }],
  [paused ? { text: '▶️ Reanudar compras', callback_data: 'reanudar' } : { text: '⏸ Pausar compras', callback_data: 'pausar' }],
  [{ text: '🖥 Abrir la página', url: PAGE_URL }, { text: '🔐 Vincular página', callback_data: 'vincular' }],
]

export function tradeText(t: Trade, p: Portfolio): string {
  const head = t.side === 'compra' ? `🟢 <b>${mine(t) ? 'Compraste' : 'Compré'} ${esc(t.name)}</b>` : `🔴 <b>${mine(t) ? 'Vendiste' : 'Vendí'} ${esc(t.name)}</b>`
  const lines = [head, `${t.side === 'compra' ? 'Total' : 'Recibido'}: ${money(t.side === 'compra' ? t.grossMXN + t.costsMXN : t.grossMXN - t.costsMXN)} · costos ${money(t.costsMXN)}`]
  if (t.pnlMXN !== undefined) lines.push(`${t.pnlMXN >= 0 ? 'Ganancia' : 'Pérdida'}: <b>${signed(t.pnlMXN)}</b> (${pct(t.pnlPct ?? 0)})`)
  lines.push(esc(t.reason), `Cartera ficticia: ${money(equityOf(p))}`)
  return lines.join('\n')
}

export function walletText(s: BotState): string {
  const p = mainOf(s), v = equityOf(p)
  const rows = p.positions.map((x) => `• <b>${esc(x.name)}</b>: ${money(x.valueMXN)} (${pct(x.valueMXN / x.costMXN - 1)})${x.auto ? ' 🤖' : ''}`)
  return [`💼 <b>${money(v)}</b> (${pct(v / p.initialCash - 1)})`, `Efectivo: ${money(p.cash)}`, '', ...(rows.length ? rows : ['Todavía no hay nada comprado.']), '', 'Dinero ficticio.'].join('\n')
}

export function profitText(s: BotState, now: number): string {
  const p = mainOf(s), v = equityOf(p)
  const since = (ms: number) => { const e = p.equity.filter((x) => x.t <= now - ms).at(-1); return e ? v - e.v : null }
  const day = since(86_400_000), week = since(7 * 86_400_000)
  const sells = p.trades.filter((t) => t.side === 'venta')
  const wins = sells.filter((t) => t.pnlMXN! > 0).length
  return [
    `📈 <b>${signed(v - p.initialCash)}</b> desde el inicio (${pct(v / p.initialCash - 1)})`,
    day === null ? 'Últimas 24 horas: aún sin historia' : `Últimas 24 horas: ${signed(day)}`,
    week === null ? 'Últimos 7 días: aún sin historia' : `Últimos 7 días: ${signed(week)}`,
    sells.length ? `Ventas con ganancia: ${wins} de ${sells.length}` : 'Todavía no hay ventas.',
    `Comisiones e impuestos: ${money(p.costsPaid)}`,
  ].join('\n')
}

export function movesText(s: BotState): string {
  const last = mainOf(s).trades.slice(-8).reverse()
  if (!last.length) return '🧾 Todavía no hay movimientos.'
  return ['🧾 <b>Últimos movimientos</b>', ...last.map((t) =>
    `${t.side === 'compra' ? (mine(t) ? '🟢 Compraste' : '🟢 Compré') : mine(t) ? '🔴 Vendiste' : '🔴 Vendí'} <b>${esc(t.name)}</b> · ${when(t.t)}\n${t.side === 'compra' ? money(t.grossMXN + t.costsMXN) : `${signed(t.pnlMXN!)} (${pct(t.pnlPct!)})`}`)].join('\n')
}

export const marketsText = (snap: Snapshot): string =>
  ['🕒 <b>Mercados</b> (hora de CDMX)', ...snap.markets.map((m) => `${m.open ? '🟢' : '⚪️'} ${m.name}: ${m.open ? 'abierto' : 'cerrado'} · ${m.hours}`), '', `Dólar: ${money(snap.fx.USD)}`].join('\n')

export function coinText(q: string, d: DexPair | undefined): string {
  if (!d) return `🔎 No encontré «${esc(q)}» en los intercambios que revisa DEX Screener.`
  const c = (ok: boolean, t: string) => `${ok ? '✅' : '❌'} ${t}`
  return [
    `🔎 <b>${esc(d.symbol)}</b> (${esc(d.name)}) en ${esc(d.chain)}`,
    `Precio: ${d.price.toPrecision(4)} USD · 24 h: ${pct(d.change24h)}`,
    c(d.ageDays >= MIN_AGE_DAYS, `Antigüedad: ${Math.floor(d.ageDays)} días`),
    c(d.liquidityUsd >= MIN_LIQUIDITY, `Liquidez: ${Math.round(d.liquidityUsd).toLocaleString('es-MX')} USD`),
    c(d.sells24h >= 50 && d.sells24h >= d.buys24h * 0.3, `Se está pudiendo vender: ${d.sells24h} ventas en 24 h`),
    c(d.change24h <= 0.6, d.change24h > 0.6 ? 'Ya subió demasiado hoy' : 'No ha subido demasiado hoy'),
    '', passesFilters(d) && d.change24h <= 0.6 ? 'Pasa los filtros básicos. Eso no significa que vaya a subir.' : 'No pasa los filtros del bot.',
    'Puede haber copias con el mismo nombre; esta es la de mayor liquidez.',
  ].join('\n')
}

export function summaryText(s: BotState, snap: Snapshot): string {
  const today = mainOf(s).trades.filter((t) => cdmxDate(t.t) === cdmxDate(snap.updatedAt))
  const b = today.filter((t) => t.side === 'compra').length
  return ['☀️ <b>Resumen del día</b>', '', walletText(s).replace('💼 ', ''), '', profitText(s, snap.updatedAt).replace('📈 ', ''), '', `Hoy: ${b} compras y ${today.length - b} ventas.`].join('\n')
}

const back = [{ text: '⬅️ Menú', callback_data: 'menu' }]
const chunk = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n))

/** Precio con cifras útiles, desde fracciones de centavo hasta miles. */
const price = (x: number, ccy: string) => `${x >= 1 ? x.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : x.toPrecision(4)} ${ccy === 'USDT' ? 'USD' : ccy}`
const pilotButton = (x: Position): Button[] => [x.auto ? { text: '⏹ Quitar piloto automático', callback_data: `p:${x.id}:0` } : { text: '🤖 Activar piloto automático', callback_data: `p:${x.id}:1` }]

/** Estado del piloto automático de una compra y los precios en que vendería. */
export function pilotReply(x: Position, snap: Snapshot): Reply {
  const l = sellLevels(x.auto ? x : { ...x, auto: { since: snap.updatedAt, peak: x.lastPrice } }, snap.watch.find((w) => w.symbol === x.symbol)?.average)
  const lines = [`🤖 <b>${esc(x.name)}</b>: piloto automático ${x.auto ? 'activado' : 'apagado'}`, '', esc(pilotRule(x.market)), '', `Precio ahora: ${price(x.lastPrice, x.currency)}`]
  if (l.half) lines.push(`Vende la mitad si sube a: <b>${price(l.half, x.currency)}</b>`)
  if (l.stop) lines.push(`${l.monthly ? 'Vende si en la revisión está debajo de' : 'Vende todo si baja a'}: <b>${price(l.stop, x.currency)}</b>`)
  if (l.until && x.auto) lines.push(`Vende lo que quede el ${when(l.until)}`)
  if (l.monthly && l.stop && x.lastPrice < l.stop) lines.push('', 'Hoy ya está debajo de ese precio. Si sigue así en la próxima revisión, la venderá.')
  return { text: lines.join('\n'), keyboard: [pilotButton(x), [{ text: '⬅️ Piloto automático', callback_data: 'piloto' }, ...back]] }
}

/** El aviso de un movimiento. Una compra de Fabian trae el botón para que el bot la vigile. */
export function tradeReply(t: Trade, p: Portfolio): Reply {
  const pos = t.side === 'compra' && t.strategy === 'manual' ? p.positions.find((x) => x.symbol === t.symbol && x.strategy === 'manual') : undefined
  return { text: `${tradeText(t, p)}${pos?.auto ? '\n🤖 El piloto automático ya la vigila.' : ''}`, ...(pos ? { keyboard: [pilotButton(pos)] } : {}) }
}

/** Compras y ventas manuales. Devuelve null si el mensaje no trata de eso. */
async function trading(input: string, id: string, state: BotState, snap: Snapshot, act: Actions | undefined): Promise<Reply | null> {
  const text = input.trim(), cmd = text.replace(/^\//, '').toLowerCase()
  const isOurs = /^(comprar|vender|piloto|vincular|desvincular|start vincular)\b/.test(cmd) || /^[cvp]:/.test(text)
  if (!isOurs) return null
  if (!act) return { text: 'Esto solo funciona en la versión de la nube.', keyboard: menu(state.paused) }
  const p = mainOf(state)
  const done = async (o: OrderRequest): Promise<Reply> => {
    try {
      const r = await act.order(o)
      if (r.trade) return { text: tradeText(r.trade, p).replace(/\nCartera ficticia:.*$/, ''), keyboard: [...(r.position ? [pilotButton(r.position)] : []), ...menu(state.paused)] }
      if (r.position) return pilotReply(r.position, snap)
      return { text: `⏳ La bolsa está cerrada o su precio no es reciente. ${o.side === 'compra' ? 'Compro' : 'Vendo'} <b>${esc(r.pending!.name)}</b> en cuanto se pueda. La puedes cancelar en la página.`, keyboard: menu(state.paused) }
    } catch (e) {
      if (!(e instanceof OrderError)) throw e
      return { text: `No se hizo. ${esc(e.message)}`, keyboard: menu(state.paused) }
    }
  }
  if (cmd === 'vincular' || cmd === 'start vincular') {
    const code = await act.code()
    return { text: `🔐 Tu código es <code>${code}</code>\n\nEscríbelo en la página. Sirve una sola vez y vence en 10 minutos. No se lo des a nadie.`, keyboard: [[{ text: 'Quitar acceso a todos los teléfonos', callback_data: 'desvincular' }], back] }
  }
  if (cmd === 'desvincular') { await act.unlink(); return { text: 'Listo. Ningún teléfono puede operar desde la página hasta que lo vincules otra vez.', keyboard: menu(state.paused) } }
  if (cmd === 'comprar') {
    const quick = ['Bitcoin', 'Ethereum', 'Solana', 'Dólar', 'Nvidia', 'Apple'].flatMap((n) => { const i = findByName(n); return i ? [{ text: n, callback_data: `c:${i.symbol}` }] : [] })
    return { text: `🛒 Tienes ${money(p.cash)} en efectivo.\n\nElige una, o escríbeme qué y cuánto. Por ejemplo: <code>comprar walmart 1500</code>`, keyboard: [...chunk(quick, 3), back] }
  }
  if (cmd === 'vender') {
    if (!p.positions.length) return { text: 'No hay nada que vender.', keyboard: menu(state.paused) }
    return { text: '💸 ¿Cuál vendes?', keyboard: [...p.positions.slice(0, 20).map((x) => [{ text: `${x.name} · ${money(x.valueMXN)}`, callback_data: `v:${x.id}` }]), back] }
  }
  const b = /^c:([^:]+)(?::(\d+))?$/.exec(text)
  if (b) {
    const inst = findByName(b[1])
    if (!inst) return { text: 'No conozco esa acción o moneda.', keyboard: menu(state.paused) }
    if (b[2]) return done({ id, side: 'compra', symbol: inst.symbol, amountMXN: +b[2] })
    return { text: `¿Cuánto de <b>${esc(inst.name)}</b>? Al tocar un monto, la compra se hace.`, keyboard: [...chunk([250, 500, 1000, 1500, 2000, 3000].filter((n) => n <= p.cash).map((n) => ({ text: `$${n.toLocaleString('es-MX')}`, callback_data: `c:${inst.symbol}:${n}` })), 3), back] }
  }
  const v = /^v:([\w-]+)(?::(\d+))?$/.exec(text)
  if (v) {
    const pos = p.positions.find((x) => x.id === v[1])
    if (!pos) return { text: 'Esa compra ya no está en la cartera.', keyboard: menu(state.paused) }
    if (v[2]) return done({ id, side: 'venta', positionId: pos.id, fraction: Math.min(100, Math.max(1, +v[2])) / 100 })
    return { text: `<b>${esc(pos.name)}</b> vale ${money(pos.valueMXN)} (${pct(pos.valueMXN / pos.costMXN - 1)}). Al tocar, la venta se hace.`, keyboard: [[25, 50, 100].map((n) => ({ text: n === 100 ? 'Vender todo' : `Vender ${n}%`, callback_data: `v:${pos.id}:${n}` })), ...(pos.strategy === 'manual' ? [pilotButton(pos)] : []), back] }
  }
  if (cmd === 'piloto') {
    const own = p.positions.filter((x) => x.strategy === 'manual')
    if (!own.length) return { text: '🤖 Con el piloto automático, el bot vigila y vende una compra tuya con sus reglas. Ahora no tienes compras tuyas.', keyboard: menu(state.paused) }
    return { text: '🤖 <b>Piloto automático</b>\n\nEl bot vigila y vende por ti las compras que elijas. Toca una para ver cuándo la vendería.', keyboard: [...own.slice(0, 20).map((x) => [{ text: `${x.auto ? '✅' : '⚪️'} ${x.name} · ${money(x.valueMXN)}`, callback_data: `p:${x.id}` }]), back] }
  }
  const a = /^p:([\w-]+)(?::([01]))?$/.exec(text)
  if (a) {
    const pos = p.positions.find((x) => x.id === a[1])
    if (!pos) return { text: 'Esa compra ya no está en la cartera.', keyboard: menu(state.paused) }
    if (a[2]) return done({ id, side: 'piloto', positionId: pos.id, on: a[2] === '1' })
    return pilotReply(pos, snap)
  }
  const w = /^comprar\s+(.+?)\s+\$?([\d,]+(?:\.\d+)?)(?:\s*(?:pesos|mxn))?$/.exec(cmd)
  if (w) {
    const inst = findByName(w[1])
    if (!inst) return { text: `No encontré «${esc(w[1])}» en mi lista. Para otras monedas, usa "Revisar una moneda" en la página.`, keyboard: menu(state.paused) }
    return done({ id, side: 'compra', symbol: inst.symbol, amountMXN: +w[2].replace(/,/g, '') })
  }
  return { text: cmd.startsWith('comprar') ? 'Escríbelo así: <code>comprar bitcoin 500</code>' : 'Toca 💸 Vender y elige cuál.', keyboard: menu(state.paused) }
}

/** Responde un botón o mensaje. Puede cambiar `state.paused`. */
export async function answer(input: string, state: BotState, snap: Snapshot, find = search, act?: Actions, id = ''): Promise<Reply> {
  const order = await trading(input, id, state, snap, act)
  if (order) return order
  const cmd = input.trim().replace(/^\//, '').replace(/@\w+$/, '').toLowerCase()
  const r = (text: string): Reply => ({ text, keyboard: menu(state.paused) })
  switch (cmd) {
    case 'start': case 'menu': case 'ayuda': case 'help': return r('Hola. Soy Brockent y opero tu cartera ficticia. Te aviso de cada compra y venta.\n\n¿Qué quieres ver?')
    case 'cartera': return r(walletText(state))
    case 'ganancias': return r(profitText(state, snap.updatedAt))
    case 'movimientos': return r(movesText(state))
    case 'mercados': return r(marketsText(snap))
    case 'resumen': return r(summaryText(state, snap))
    case 'revisar': return r('🔎 Escríbeme el nombre o la dirección de la moneda, por ejemplo: BONK')
    case 'pausar': state.paused = true; return r('⏸ Compras en pausa. Sigo vigilando y vendiendo lo que ya tengo.')
    case 'reanudar': state.paused = false; return r('▶️ Listo, vuelvo a comprar cuando haya señal.')
  }
  if (!cmd || cmd.length > 80) return r('No entendí. Elige una opción del menú.')
  try { return r(coinText(input.trim(), (await find(input.trim()))[0])) } catch { return r('No pude consultar los precios en este momento. Intenta en un minuto.') }
}

export class Telegram {
  private offset = 0
  private token: string
  private chatId: string | undefined
  private call: typeof fetch
  constructor(token: string, chatId: string | undefined, call: typeof fetch = fetch) {
    this.token = token; this.chatId = chatId || undefined; this.call = call
  }

  /** Los errores nunca incluyen la dirección, porque contiene el token. */
  private async api(method: string, body: object, timeoutMs = 15_000): Promise<any> {
    let res: Response
    try {
      res = await this.call(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
      })
    } catch { throw new Error(`Telegram no respondió (${method})`) }
    const json: any = await res.json().catch(() => ({}))
    if (!json.ok) throw new Error(`Telegram rechazó ${method}: ${json.description ?? res.status}`)
    return json.result
  }

  private post(chat: string | number, r: Reply) {
    return this.api('sendMessage', {
      chat_id: chat, text: r.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(r.keyboard ? { reply_markup: { inline_keyboard: r.keyboard } } : {}),
    })
  }

  async send(r: Reply) { if (this.chatId) await this.post(this.chatId, r) }

  async notify(state: BotState, trades: { portfolio: string; trade: Trade }[]) {
    const p = mainOf(state)
    for (const { portfolio, trade } of trades) if (portfolio === p.id) await this.send(tradeReply(trade, p))
  }

  /** A partir de las 20:00 de CDMX, una vez al día. */
  async dailySummary(state: BotState, snap: Snapshot, now: number) {
    const d = cdmxDate(now)
    if (!this.chatId || state.lastSummary === d || cdmxHour(now) < 20) return
    await this.send({ text: summaryText(state, snap), keyboard: menu(state.paused) })
    state.lastSummary = d
  }

  /** Contesta un mensaje o botón. Solo al chat configurado; a los demás los ignora. */
  async handle(u: any, state: BotState, snapshot: Snapshot, act?: Actions): Promise<void> {
    const chat = (u.message ?? u.callback_query?.message)?.chat
    const input: string | undefined = u.callback_query?.data ?? u.message?.text
    if (!chat || !input) return
    if (!this.chatId) {
      // Aún sin configurar: solo le dice a quien escribe cuál es su propio número de chat.
      if (chat.type === 'private') await this.post(chat.id, { text: `Tu número de chat es <code>${chat.id}</code>. Guárdalo como TELEGRAM_CHAT_ID y seré solo tuyo.` })
      return
    }
    if (String(chat.id) !== String(this.chatId)) return
    if (u.callback_query) await this.api('answerCallbackQuery', { callback_query_id: u.callback_query.id }).catch(() => {})
    await this.post(chat.id, await answer(input, state, snapshot, search, act, `tg-${u.update_id}`))
  }

  /** Para cuando corre en una computadora, sin dirección pública que reciba los mensajes. */
  async poll(getState: () => { state: BotState; snapshot: Snapshot }, waitSec = 0): Promise<void> {
    const updates: any[] = await this.api('getUpdates', { offset: this.offset, timeout: waitSec, allowed_updates: ['message', 'callback_query'] }, (waitSec + 15) * 1000)
    for (const u of updates) {
      this.offset = u.update_id + 1
      const { state, snapshot } = getState()
      await this.handle(u, state, snapshot)
    }
    // Confirma lo leído para no contestarlo dos veces en la siguiente ejecución.
    if (updates.length && !waitSec) await this.api('getUpdates', { offset: this.offset, timeout: 0 })
  }

  /** Telegram manda cada mensaje a `url` con `secret` en un encabezado, para rechazar imitaciones. */
  setWebhook(url: string, secret: string) {
    return this.api('setWebhook', { url, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false })
  }

  setCommands() {
    return this.api('setMyCommands', { commands: [
      { command: 'menu', description: 'Ver el menú' }, { command: 'cartera', description: 'Mi cartera' }, { command: 'ganancias', description: 'Resultados' },
      { command: 'comprar', description: 'Comprar' }, { command: 'vender', description: 'Vender' }, { command: 'piloto', description: 'Piloto automático' },
      { command: 'movimientos', description: 'Últimos movimientos' }, { command: 'mercados', description: 'Mercados abiertos' },
    ] })
  }
}
