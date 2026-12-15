import "server-only";
import { WINDOW, closedEdge, type Market } from "@/lib/hush/market";
import { minimum, toBase } from "@/lib/hush/amount";
import { guardedVolume, participationUnits } from "@/lib/hush/liquidity";
import type { MarketSnapshot, MarketSource, Period, SizeGuide } from "@/lib/hush/workspace";
import { loadCandles, loadTrades, marketCandles, marketSummary, recentTrades } from "./coingecko";
import { providerIssue } from "./http";

export async function marketSnapshot(market: Market, period: Period): Promise<MarketSnapshot> {
  const [summary, candles, trades] = await Promise.allSettled([
    marketSummary(market), marketCandles(market, period), recentTrades(market),
  ]);
  const issues: MarketSnapshot["issues"] = [];
  function pick<T>(part: PromiseSettledResult<{ value: T; source: MarketSource }>, section: string, fallback: T) {
    if (part.status === "fulfilled") return part.value;
    issues.push({ section, ...providerIssue(part.reason) });
    return { value: fallback, source: null };
  }
  const pool = pick(summary, "Market stats", null);
  const bars = pick(candles, "Chart", []);
  const tape = pick(trades, "Recent trades", []);
  return {
    market: market.symbol, period, fetchedAt: Date.now(),
    sources: { summary: pool.source, chart: bars.source, trades: tape.source },
    summary: pool.value, candles: bars.value, trades: tape.value, issues,
  };
}

export async function liquidityGuide(market: Market, budget: string, participation: string): Promise<SizeGuide> {
  const end = closedEdge();
  const start = end - WINDOW;
  const range = { start, end };
  const [candles, recent] = await Promise.all([loadCandles(market, range), loadTrades(market, range)]);
  const candle = candles.find(item => item.time === start);
  const observed = candle?.volume ?? null;
  const coverage = recent.coverage.get(start);
  const guarded = guardedVolume(observed, recent.trades, coverage?.complete === true);
  const expired = closedEdge() !== end;
  const status = expired || !candle ? "unavailable" : !guarded.positive ? "empty"
    : guarded.covered ? "sized" : "unavailable";
  const message = expired ? "A new window closed. Refresh liquidity to recalculate."
    : !candle ? "The latest closed candle is unavailable. A market quote can still be requested."
    : status === "empty" ? "The reference pool reported no volume in this window."
    : !guarded.covered ? coverage?.reason ?? "Trade coverage is incomplete."
    : "This size is calculated from usable volume in the latest closed five-minute window.";
  return {
    market: market.symbol, ...range, status, message,
    observed, usable: guarded.usable, topWalletShare: guarded.top,
    amount: status === "sized" ? minimum(toBase(budget), participationUnits(observed, guarded, participation)).toString() : "0",
  };
}
