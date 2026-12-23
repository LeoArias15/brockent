import type { Bucket, Market, StrategyId } from '../../shared/types.ts'

export const strategyCopy: Record<StrategyId, { name: string; buys: string; sells: string }> = {
  impulso_mensual: {
    name: 'Impulso mensual', buys: 'Compra las acciones que más subieron en el último año. Revisa una vez al mes para pagar menos comisiones.',
    sells: 'Vende si, en la revisión del mes, el precio quedó debajo de su promedio de 200 días.',
  },
  tendencia: {
    name: 'Tendencia', buys: 'Compra Bitcoin o Ethereum cuando el precio lleva meses subiendo.', sells: 'Vende cuando el precio cierra debajo de su promedio de 50 días.',
  },
  ruptura_volumen: {
    name: 'Ruptura con volumen', buys: 'Compra una criptomoneda cuando supera su máximo de 20 días con el doble de volumen normal.', sells: 'Vende cuando cae 10% desde su punto más alto.',
  },
  salto_memecoin: {
    name: 'Salto de memecoin', buys: 'Compra una memecoin que sube entre 20% y 60% en un día con el triple de volumen normal.',
    sells: 'Vende la mitad si duplica su precio, todo si cae 25% desde su punto más alto, y siempre a las 72 horas.',
  },
  manual: { name: 'Compra tuya', buys: 'La pediste tú.', sells: 'Solo tú la vendes. Activa el piloto automático para que el bot la venda con su regla.' },
}
export const marketName: Record<Market, string> = {
  MX: 'México', US: 'Estados Unidos', UK: 'Londres', AE: 'Dubái', crypto: 'Cripto', memecoins: 'Memecoin', dex: 'Memecoin fuera de Binance', fx: 'Tipo de cambio',
}
export const bucketInfo: Record<Bucket | 'cash', { name: string; hue: string }> = {
  stocks: { name: 'Acciones', hue: 'var(--stocks)' }, crypto: { name: 'Cripto', hue: 'var(--crypto)' }, memecoins: { name: 'Memecoins', hue: 'var(--meme)' }, cash: { name: 'Efectivo', hue: 'var(--cash)' },
}
export const bucketOfMarket = (m: Market): Bucket => (m === 'crypto' || m === 'fx' ? 'crypto' : m === 'memecoins' || m === 'dex' ? 'memecoins' : 'stocks')
export const TELEGRAM_URL = 'https://t.me/crypo1bot'
