import type { MarketId } from "./market";
import type { MarketCandle, MarketTrade, Period } from "./workspace";

export type FlowWindow = {
  buys: number;
  sells: number;
  buyVolume: string;
  sellVolume: string;
};

export type PoolFlow = { short: FlowWindow; day: FlowWindow; time: number };
export type FeedState = "connecting" | "streaming" | "polling";

export type FeedEvent =
  | { type: "status"; state: FeedState; terminal?: boolean }
  | { type: "candle"; market: MarketId; period: Period; candle: MarketCandle }
  | { type: "trade"; market: MarketId; trade: MarketTrade }
  | { type: "flow"; market: MarketId; flow: PoolFlow };

export function mergeCandles(history: MarketCandle[], live: MarketCandle[]) {
  if (!live.length) return history;
  const candles = new Map(history.map(candle => [candle.time, candle]));
  for (const update of live) {
    const current = candles.get(update.time);
    if (!current || Number(update.volume) >= Number(current.volume)) candles.set(update.time, update);
  }
  return [...candles.values()].sort((a, b) => a.time - b.time).slice(-300);
}

export function mergeTrades(history: MarketTrade[], live: MarketTrade[]) {
  if (!live.length) return history;
  const historyIds = new Set(history.map(trade => trade.id));
  const counts = new Map<string, number>();
  const fingerprint = (trade: MarketTrade) => trade.signature
    ? `${trade.signature}:${trade.side}:${Number(trade.usd).toPrecision(6)}` : null;
  for (const trade of history) {
    const key = fingerprint(trade);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const additions = live.filter(trade => {
    if (historyIds.has(trade.id)) return false;
    const key = fingerprint(trade);
    const covered = key ? counts.get(key) ?? 0 : 0;
    if (key && covered) counts.set(key, covered - 1);
    return !covered;
  });
  return [...additions, ...history].sort((a, b) => b.time - a.time).slice(0, 50);
}

export type MarketVenue = {
  address: string;
  dex: string;
  price: string | null;
  reserve: string | null;
  volume: string | null;
  reference: boolean;
};
