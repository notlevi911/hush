import type { MarketId } from "./market";
import type { Units } from "./quotes";

export const PERIODS = {
  "5m": { frame: "minute", aggregate: 5, seconds: 300 },
  "15m": { frame: "minute", aggregate: 15, seconds: 900 },
  "1h": { frame: "hour", aggregate: 1, seconds: 3600 },
  "4h": { frame: "hour", aggregate: 4, seconds: 14_400 },
  "1D": { frame: "day", aggregate: 1, seconds: 86_400 },
} as const;

export const PERIOD_KEYS = ["5m", "15m", "1h", "4h", "1D"] as const;
export type Period = keyof typeof PERIODS;
export type Side = "buy" | "sell";
export type MarketSource = "pro" | "public";

export type MarketSummary = {
  market: MarketId;
  price: string | null;
  change: string | null;
  volume: string | null;
  reserve: string | null;
  updatedAt: number;
};

export type MarketCandle = {
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
};

export type MarketTrade = {
  id: string;
  time: number;
  side: Side;
  price: string;
  usd: string;
  signature?: string;
};

export type MarketSnapshot = {
  sources: { summary: MarketSource | null; chart: MarketSource | null; trades: MarketSource | null };
  market: MarketId;
  period: Period;
  summary: MarketSummary | null;
  candles: MarketCandle[];
  trades: MarketTrade[];
  fetchedAt: number;
  issues: { section: string; code: string; message: string }[];
};

export type SizeGuide = {
  market: MarketId;
  start: number;
  end: number;
  observed: string | null;
  usable: string | null;
  topWalletShare: string | null;
  status: "sized" | "empty" | "unavailable";
  message: string;
  amount: string;
};

export type PaperQuote = {
  id: string;
  market: MarketId;
  side: Side;
  inputRaw: string;
  outputRaw: string;
  minimumRaw: string;
  input: string;
  expected: string;
  minimum: string;
  worstPrice: string;
  impact: string;
  slippageBps: number;
  fetchedAt: number;
  expiresAt: number;
  route: string[];
  units: Units;
  blocks: string[];
};

export type PaperOrder = {
  id: string;
  market: MarketId;
  side: Side;
  cash: string;
  quantityRaw: string;
  quantity: string;
  price: string;
  realized: string | null;
  time: number;
  route: string[];
};

export type Position = {
  market: MarketId;
  raw: string;
  cost: string;
  quantity: string | null;
  averageCost: string | null;
};

export type Portfolio = {
  cash: string;
  startingCash: string;
  realized: string;
  positions: Position[];
  orders: PaperOrder[];
  hasMoreOrders: boolean;
};

export type Valuation = {
  market: MarketId;
  raw: string;
  cash: string | null;
  issue: string | null;
  fetchedAt: number | null;
};
