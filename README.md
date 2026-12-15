# hush

hush is a paper trading desk for USDC spot buys on Solana. Replay an adaptive strategy and a fixed schedule over the same five-minute windows, inspect the source data behind a paper proposal, and compare candidate sizes using read-only quotes.

## Quick start

Use Node.js 22 or later.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The synthetic COINx fixture opens with a 50,000 USDC ticket, a 12-hour window, a 2,000 USDC maximum slice, and a 10% participation cap.

1. Run the paper replay. Use the **Quiet windows** filter and select the 08:05 row. Compare each proposal's observed and guarded participation.
2. Select the 08:15 row to see how wallet concentration changes usable volume, or the 08:20 row to see the price ceiling skip both proposals.
3. Select **Check current quotes** in fixture mode to inspect three synthetic estimates and the same price and impact checks the live panel uses.

Fixture trades and quotes are synthetic. Live mode uses actual provider data and shows unavailable or partial results when a check cannot be completed.

## Live data

Copy the server settings template before switching to live mode.

```sh
cp .env.example .env.local
```

| Setting | Purpose |
| --- | --- |
| `COINGECKO_API_KEY` | CoinGecko Pro pool data, OHLCV and historical trade range access |
| `JUPITER_API_KEY` | Jupiter Swap V2 read-only order quotes |
| `SOLANA_RPC_URL` | Optional HTTPS mainnet RPC override |

Fill in the settings locally and restart the server. Pick **Live providers** and an allowlisted market. A blank replay end uses the newest completed UTC boundary. A custom UTC end must land on a five-minute boundary. The quote panel loads the newest closed window independently of the historical replay. The keys stay in server modules and the settings file is ignored by Git.

The preferred market is COINx, with NVDAx available as a fallback. The issuer registry and CoinGecko pool metadata agree on the Solana mint and USDC orientation for both Raydium CLMM pools. The default Solana mainnet RPC confirmed six USDC decimals and eight decimals for both xStocks. Mainnet reads supply data for paper proposals.

### Verified live snapshot

- **COINx replay**, 2026-12-14 11:00–23:00 UTC. Select **Use verified COINx window** in live mode. CoinGecko Pro returned all 144 candles and complete trade coverage for all 35 active windows. Adaptive proposed 1,697.724144 USDC and fixed proposed 48,958.333334 USDC. Guarded participation exceeded 10% in 0 adaptive windows and 17 fixed windows.
- **COINx live quotes**, 2026-12-15 13:33:55 UTC, with an explicit ceiling of 99.6624625197839664 USDC per COINx. Both returned routes passed the price check. The 50,000 USDC budget quoted 4.3500% absolute impact and the 347.222222 USDC fixed slice quoted 0.6356%. Both exceeded the 0.5% limit. CoinGecko lacked the latest closed candle, so the adaptive slice was skipped.
- **NVDAx fallback quotes**, 2026-12-15 13:33:55 UTC. Jupiter returned quotes for all three sizes, including a 1.898030 USDC adaptive candidate. The active multiplier was 1.0028200945446666. CoinGecko's candle unit basis was unverified, so the comparison withheld the price verdict and suggestion.

These observations are recorded snapshots. The app requests fresh values for each current quote comparison.

- [CoinGecko pool metadata](https://docs.coingecko.com/reference/pool-address), [OHLCV](https://docs.coingecko.com/reference/pool-ohlcv-contract-address), and [trade range](https://docs.coingecko.com/reference/pool-trades-contract-address-range)
- [Jupiter order quotes](https://developers.jup.ag/docs/api-reference/swap/order)
- [xStocks display units](https://docs.xstocks.fi/developers/multipliers) and [Solana Scaled UI Amount](https://solana.com/docs/tokens/extensions/scaled-ui-amount)

## Model

- A paper proposal uses the most recently closed candle. A missing candle skips both strategies. A reported zero-volume candle can still show the fixed proposal if the price passes.
- Sizing uses 1 USDC ≈ 1 USD. Observed participation uses reported candle volume. Guarded participation uses usable volume after the wallet concentration heuristic. A dominant wallet is a concentration signal. It cannot establish whether trades were wash trades.
- A range needs a valid terminal trade page and valid rows for the assessed window. An empty trade sample beside a positive-volume candle leaves the adaptive proposal and guarded metrics unassessed.
- Fixed slices use equal original-budget portions, with the base-unit remainder in the final slice. Both strategies share the same maximum slice and ceiling. Skipped fixed amounts remain unallocated.
- Jupiter prices use minimum output after 50 bps slippage and a 0.5 percentage-point absolute impact limit. The app excludes JupiterZ RFQ routes because their quotes return zero slippage. The quote comparison uses Solana mint units and blocks scaled-price checks when the CoinGecko unit basis is ambiguous. A Jupiter route can use venues other than the reference pool.
- Paper allocations and quotes do not establish fills, costs saved, or execution performance. The app has no wallet connection, signing or trade submission.

## Verification

```sh
npm test
npm run lint
npm run typecheck
npm run build
npm start
```

`lib/hush` holds the domain rules, `lib/providers` holds server adapters, and `fixtures` provides the no-key demo. Route handlers live in `app/api`, with the browser desk under `app`.
