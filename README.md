# hush

hush is a Solana xStock trading workspace for COINx and NVDAx. It shows live Raydium pool prices, candlesticks, volume and trades. The order ticket uses Jupiter quotes for paper buys and sells, with a portfolio and an order history that persist on the server.

## Run locally

Use Node.js 22.13 or later.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). Put the provider credentials in the server environment or the ignored `.env.local` file. Restart the server after changing them.

| Setting | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | CoinGecko Pro pool snapshots, candles and trades. Liquidity sizing also uses the historical trade range endpoint. |
| `JUPITER_API_KEY` | Jupiter Swap v2 order quotes for buying, selling and valuing open paper positions. |
| `SOLANA_RPC_URL` | Optional HTTPS mainnet RPC override for mint decimals, xStock multipliers and quote block expiry. |
| `PAPER_DB_PATH` | Optional absolute SQLite path. Defaults to `.hush/paper.sqlite`. |

Paper accounts start with 100,000 virtual USDC. The browser stores an HTTP-only account cookie. The server stores cash, open positions, preview expiry, receipts, and cost basis in SQLite. Keep the cookie to reopen the same account. For a self-hosted deployment, configure a writable persistent database path. The implementation assumes a Node server with persistent local storage.

## Trade and inspect the market

1. Pick COINx or NVDAx from the watchlist. Choose a 5m, 15m, 1h, 4h or daily interval. Pan and zoom the chart, switch to a close-price line, or toggle volume and the 20-bar moving average. The chart supports keyboard inspection with the arrow keys.
2. Enter a buy amount in USDC or a sell amount in displayed xStock units. Use the ticket settings for a maximum buy price, a minimum sell price, or a price-impact limit.
3. Select **Review order** to get a live Jupiter quote. Confirm the paper order before the quote expires. The simulated fill uses the minimum output in that quote. A price setting guards immediate confirmation. It does not create a resting order.
4. Open **Positions** to see balances, average cost, cash, quote-valued positions and P&L. Open **Orders** for the durable paper fill history. Selecting **Max** when selling uses the exact full raw holding.

**Liquidity sizing** is available on the buy ticket. It sizes from the latest completed five-minute reference-pool candle and verified trade coverage, using 1 USDC ≈ 1 USD for this estimate. A dominant signer reduces usable volume when their share exceeds 50%. Missing or incomplete activity leaves sizing unavailable, while Jupiter can still return an independent route quote.

## Data and fills

- Charts and market tape come from [CoinGecko Onchain](https://docs.coingecko.com/reference/pool-ohlcv-contract-address). The market header shows the last observed trade time. A quiet pool can have an older last candle even when Jupiter has current routes elsewhere.
- [Jupiter Swap v2](https://developers.jup.ag/docs/api-reference/swap/order) requests use ExactIn without a taker. The quote is checked for matching mints, exact input, positive outputs, supported slippage and expiry. Quotes request 50 bps. A verified JupiterZ firm quote can return 0 bps, which the ticket shows explicitly.
- [xStocks](https://docs.xstocks.fi/developers/multipliers) and [Solana](https://solana.com/developers/docs/tokens/extensions/scaled-ui-amount) provide the mint and display-unit conventions. Paper balances hold raw token units and apply the active multiplier for display. CoinGecko chart and trade prices remain on the provider’s basis. Price limits and paper fills use Jupiter routes in RPC-normalized display units.
- Reviewed quotes expire after at most 30 seconds. Confirming one atomically rechecks paper balances and records a fill. Repeating an order request returns the same receipt. Position valuation uses the minimum proceeds from a fresh Jupiter sell quote at the position’s full size.
- The app requests read-only quotes and records paper fills. It never connects to a wallet, signs a transaction, or submits a swap.

## Verification

```sh
npm test
npm run lint
npm run typecheck
npm run build
npm start
```

The application is in `app/`. Exact arithmetic and market types live under `lib/hush/`. Provider adapters, quote verification and paper storage live under `lib/providers/`.

Chart rendering uses [Lightweight Charts™](https://www.tradingview.com/) by TradingView, Inc., licensed under [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0).
