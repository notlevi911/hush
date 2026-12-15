# hush

hush is a paper trading desk for tokenized US equities on Solana. Compare COINx and NVDAx pools, size a buy against observed liquidity, and review a real Jupiter quote before recording a simulated fill. The paper account tracks cash, positions, cost basis, P&L, and orders.

Built for the [CoinGecko × Superteam Long Tail hackathon, Trading & Financial Markets track](https://superteam.fun/earn/listing/long-tail-trading-and-financial-markets-with-coingecko-data/). The initial workspace, live Pro feeds, liquidity sizing, and the Markets, Portfolio and Orders workspaces were built during the December 2026 event.

![Hush landing page with a glowing lilac canopy](docs/screenshots/landing.jpg)

## Run locally

Use Node.js 22.13 or later.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). Put provider credentials in the server environment or the ignored `.env.local` file. Restart the server after changing them.

| Setting | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | Paid CoinGecko credential for Pro REST, historical pool trades, and WebSocket streaming. The hackathon's Analyst credential works with these endpoints. |
| `COINGECKO_STREAMING` | Defaults to `true`. Set `false` to use REST polling. |
| `COINGECKO_PUBLIC_FALLBACK` | Defaults to `false`. Set `true` to allow slower public GeckoTerminal reads for chart candles, recent trades, and pool stats when Pro REST access is unavailable. |
| `JUPITER_API_KEY` | Jupiter Swap v2 quotes for buy, sell, and portfolio valuation. |
| `SOLANA_RPC_URL` | Optional HTTPS mainnet RPC override for mint decimals, xStock multipliers, and quote block expiry. |
| `PAPER_DB_PATH` | Optional SQLite path. Defaults to `.hush/paper.sqlite`. Use a writable persistent volume on a hosted Node server. |

Paper accounts start with 100,000 virtual USDC. The browser keeps an HTTP-only account cookie and the server stores your account and history in SQLite. Preserve the cookie and database to reopen the same account.

## How CoinGecko API is used

- **Live markets.** CoinGecko Pro WebSocket streams the selected pool's candlesticks, swaps, and rolling buy/sell stats. The server shares one upstream connection, broadcasts updates to the browser, and releases subscriptions once viewers leave. The terminal switches to Pro REST polling when the stream drops.
- **Market context.** Pro REST supplies historical bars, recent trades, pool liquidity, 24-hour price change, and the Solana USDC venue comparison for each xStock.
- **Liquidity sizing.** Historical pool trades and the last completed five-minute bar show how much USDC the observed volume can support at the selected participation cap. If one signer accounts for more than half of trade volume, the sizing rule removes that signer's share. A missing bar or incomplete trade coverage leaves the size unavailable. This estimate uses 1 USDC ≈ 1 USD.
- **Provider visibility.** The app labels streaming, polling, and any enabled public fallback. Market tables and charts credit their source.

[CoinGecko pool OHLCV](https://docs.coingecko.com/reference/pool-ohlcv-contract-address) · [CoinGecko WebSocket](https://docs.coingecko.com/websocket/index) · [CoinGecko pool metadata](https://docs.coingecko.com/reference/pool-address)

![Markets screen with streaming candlesticks, live pool flow, and a paper order ticket](docs/screenshots/markets.jpg)

## How Solana is used

Market prices and trade signatures come from actual Solana Raydium pools. The venue comparison restricts results to verified Solana xStock/USDC pairs. Solana mainnet RPC supplies token decimals and the active xStock multiplier, and the trade tape links real signatures to Solana Explorer.

Jupiter returns read-only ExactIn quotes without a taker. Order review shows the minimum output, worst unit price, quoted impact, and route. A paper fill uses the quote's minimum output. The ticket can enforce a price limit and an impact limit at confirmation. The server records the fill atomically and never submits a swap. Quotes expire after at most 30 seconds. Positions are valued with quotes for the full paper holding.

[Jupiter order quotes](https://developers.jup.ag/docs/api-reference/swap/order) · [Solana Scaled UI Amount](https://solana.com/developers/docs/tokens/extensions/scaled-ui-amount) · [xStocks multiplier conventions](https://docs.xstocks.fi/developers/multipliers)

![Portfolio with a paper position and quote-based valuation](docs/screenshots/portfolio.jpg)

![Orders page showing confirmed paper fills and filters](docs/screenshots/orders.jpg)

## Try the full flow

1. Select **Open terminal** on the landing page to open Markets. Choose COINx or NVDAx. Set the chart interval and inspect the latest trades or compare USDC venues.
2. Open **Liquidity sizing** on a buy ticket and check the last closed five-minute window. Use a size from the panel or enter an amount directly.
3. Select **Review order**. Check the price, estimated minimum, and max impact, then confirm the paper order before the quote expires.
4. Open **Portfolio** and **Orders**. Use **Max** on the sell ticket to close the exact raw paper position.

## Verification

```sh
npm test
npm run lint
npm run typecheck
npm run build
npm start
```

Chart rendering uses [Lightweight Charts™](https://www.tradingview.com/) by TradingView, Inc., under the Apache 2.0 license. Token icons come from the [xStocks issuer metadata](https://docs.xstocks.fi/developers). The landing uses a procedural [Three.js](https://threejs.org/) canopy.
