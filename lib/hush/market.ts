export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WINDOW = 300;
export const SLIPPAGE_BPS = 50;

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

export type MarketId = keyof typeof MARKETS;
export type Market = (typeof MARKETS)[MarketId];
export const MARKET_IDS = Object.keys(MARKETS) as MarketId[];

export const poolUrl = (pool: string) => `https://www.geckoterminal.com/solana/pools/${pool}`;
export const closedEdge = (now = Date.now()) => Math.floor(now / 1000 / WINDOW) * WINDOW;
