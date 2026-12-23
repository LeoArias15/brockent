# Brockent

Bot que compra y vende con una cartera **ficticia** de 10,000 pesos y precios reales: 40 acciones de México, Estados Unidos, Londres y Dubái, criptomonedas, memecoins y dólar/peso. Las compras manuales se pueden dejar en piloto automático (`bot/autopilot.ts`) para que el bot las venda con sus reglas. No maneja dinero real y no es asesoría financiera.

- `bot/`: motor, reglas, fuentes de precios y Telegram. Las mismas reglas corren en vivo y en las pruebas con precios pasados.
- `config/estrategias-v1.json`: qué vigila, costos y límites.
- `src/`: la página.
- `data/backtest.json`: resultados de las pruebas (`npm run backtest`).

## Cómo corre

Una función de Supabase ejecuta una revisión cada 5 minutos, guarda la cartera y avisa por Telegram. La página solo lee ese resultado público y se publica en Vercel con cada push.

Para actualizar el bot: sube el cambio y vuelve a desplegar la función `bot`, cuyo `index.ts` importa `bot/cloud.ts` fijado al commit nuevo.

## Claves

Ninguna va en este repositorio. En la nube están en Supabase Vault: `brockent_telegram_token`, `brockent_telegram_chat`, `brockent_cron_key` y `brockent_webhook_key`. Si cambias el token de Telegram, reemplázalo ahí y llama a `POST /setup`.

## En tu computadora

Requiere Node 22.18 o más nuevo.

```sh
npm install
npm test
npm run dev      # la página, con los datos de la nube
npm run build && npm start   # bot y página locales, con su propia cartera
```

`npm start` lee `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID` del entorno, si existen.

## Librerías de la interfaz

beUI, EvilCharts, affectUI, Kobra, Bencho, Arc (uiarc), BoardUI, transitions.dev, libraries.dev, shadcn/ui, Magic UI, Aceternity UI, React Bits, Motion Primitives y Tremor, en sus piezas gratuitas.
