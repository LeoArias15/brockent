import type { NewsItem } from '../../shared/types.ts'
import { crypto, memecoins, stocks } from '../config.ts'
import { get, pool } from './http.ts'

const feeds = [
  ['The Block', 'https://www.theblock.co/rss.xml'],
  ['CriptoNoticias', 'https://www.criptonoticias.com/feed/'],
  ['Cointelegraph en Español', 'https://es.cointelegraph.com/rss'],
  ['Decrypt', 'https://decrypt.co/feed'],
  ['El Financiero', 'https://www.elfinanciero.com.mx/arc/outboundfeeds/rss/?outputType=xml'],
  ['Gulf News', 'https://gulfnews.com/feed'],
] as const

const decode = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()

/** Nombres que se buscan en los titulares. Se evitan palabras ambiguas como «Meta» o «du». */
const extra: Record<string, string[]> = {
  BTCUSDT: ['BTC'], ETHUSDT: ['ETH', 'Ether'], SOLUSDT: [], XRPUSDT: ['Ripple'], BNBUSDT: [], WIFUSDT: ['WIF'], DOGEUSDT: ['DOGE'], SHIBUSDT: ['SHIB'],
  'WALMEX.MX': ['Walmex'], 'GOOGL': ['Google'], 'GFNORTEO.MX': ['Banorte'],
}
const skip = new Set(['DU.AE', 'BP.L', 'AC.MX'])
const terms = [...crypto, ...memecoins, ...stocks].filter((x) => !skip.has(x.symbol)).map((x) => ({
  symbol: x.symbol,
  re: new RegExp(`(?<![\\p{L}\\d])(?:${[x.name, ...(extra[x.symbol] ?? [])].map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\d])`, 'iu'),
}))
/** Problemas que frenan una compra nueva durante 24 horas; nunca provocan una compra. */
const danger = /hack|exploit|fraud|estafa|scam|rug ?pull|delist|deslist|bankrupt|quiebra|insolven|suspend|robo|stolen|vulnerab|sanction|sancion/i

export function parseFeed(xml: string, source: string, now = Date.now()): NewsItem[] {
  return [...xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/g)].flatMap((m) => {
    const tag = (n: string) => decode(m[1].match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`))?.[1] ?? '')
    const title = tag('title'), url = tag('link'), t = Date.parse(tag('pubDate'))
    if (!title || !/^https:\/\//.test(url) || !(t > now - 2 * 86_400_000) || t > now + 3_600_000) return []
    return [{ id: url, t, title, url, source, symbols: terms.filter((x) => x.re.test(title)).map((x) => x.symbol), alert: danger.test(title) }]
  })
}

export async function news(now = Date.now()): Promise<NewsItem[]> {
  const res = await pool([...feeds], 6, async ([name, url]) => parseFeed(await (await get(url, { tries: 1 })).text(), name, now))
  const all = res.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).sort((a, b) => b.t - a.t)
  // Solo lo que menciona algo que el bot vigila.
  return all.filter((n) => n.symbols.length).slice(0, 20)
}

export const newsAlert = (items: NewsItem[], symbol: string, now: number) =>
  items.find((n) => n.alert && n.symbols.includes(symbol) && now - n.t < 86_400_000)
