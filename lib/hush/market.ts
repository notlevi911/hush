export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WINDOW = 300;
export const SLIPPAGE_BPS = 50;
export const IMPACT_LIMIT = "0.5";

export const MARKETS = {
  COINx: {
    symbol: "COINx",
    name: "Coinbase xStock",
    pool: "w7SGmPeXoMCsjvXqgsAmUn56uypyDsjAtsxeVkaiqxa",
    mint: "Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu",
    venue: "Raydium",
  },
  NVDAx: {
    symbol: "NVDAx",
    name: "NVIDIA xStock",
    pool: "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    venue: "Raydium",
  },
} as const;

export const VERIFIED_WINDOW = {
  market: "COINx",
  start: Date.UTC(2026, 11, 14, 11) / 1000,
  end: Date.UTC(2026, 11, 14, 23) / 1000,
} as const;

export type MarketId = keyof typeof MARKETS;
export type Market = (typeof MARKETS)[MarketId];

export const poolUrl = (pool: string) => `https://www.geckoterminal.com/solana/pools/${pool}`;
export const closedEdge = (now = Date.now()) => Math.floor(now / 1000 / WINDOW) * WINDOW;
