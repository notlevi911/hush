import { Exact, fromBase, minimum, USDC_SCALE, toBase } from "./amount";
import { WINDOW } from "./market";
import type { Range, Ticket } from "./ticket";

export type Candle = { time: number; open: string | null; close: string | null; volume: string };
export type Trade = { id: string; time: number; wallet: string; usd: string; signature?: string };
export type Coverage = { complete: boolean; reason?: string };
export type ReplayData = Range & {
  candles: Candle[];
  trades: Trade[];
  coverage: Map<number, Coverage>;
  explicitBasisUnknown?: boolean;
};
type Reason =
  | "proposed" | "data_gap" | "price_unavailable" | "above_ceiling" | "zero_volume"
  | "coverage_incomplete" | "budget_used" | "below_base_unit";
type PriceCheck = "pass" | "above_ceiling" | "price_unavailable" | "data_gap";

function proposal(amount: bigint, reason: Reason, observed: string | null, usable: string | null) {
  const ratio = (volume: string | null) => volume !== null && new Exact(volume).gt(0)
    ? fromBase(amount).div(volume).toString()
    : null;
  return { amount: amount.toString(), reason, raw: ratio(observed), guarded: ratio(usable) };
}

export function deriveCeiling(explicit: string | undefined, open: string | null | undefined) {
  return explicit ?? (open && new Exact(open).gt(0) ? new Exact(open).times("1.01").toString() : null);
}

export function fixedSize(budget: bigint, windows: number, last: boolean) {
  const count = BigInt(windows);
  return budget / count + (last ? budget % count : 0n);
}

function groupTrades(data: ReplayData) {
  const groups = new Map<number, Trade[]>();
  const seen = new Set<string>();
  for (const trade of data.trades) {
    if (trade.time < data.start || trade.time >= data.end || seen.has(trade.id)) continue;
    seen.add(trade.id);
    const bucket = Math.floor(trade.time / WINDOW) * WINDOW;
    const group = groups.get(bucket) ?? [];
    group.push(trade);
    groups.set(bucket, group);
  }
  return groups;
}

export function runReplay(ticket: Ticket, data: ReplayData) {
  const candles = new Map(data.candles.map(candle => [candle.time, candle]));
  const trades = groupTrades(data);
  const budget = toBase(ticket.budget);
  const maximum = toBase(ticket.maxSlice);
  const rate = new Exact(ticket.participation).div(100);
  const anchor = candles.get(data.start)?.open ?? null;
  const ceiling = deriveCeiling(ticket.ceiling, anchor);
  let adaptiveRemaining = budget;
  let fixedRemaining = budget;
  const windows = (data.end - data.start) / WINDOW;

  const rows = Array.from({ length: windows }, (_, index) => {
    const time = data.start + index * WINDOW;
    const candle = candles.get(time);
    const observed = candle?.volume ?? null;
    const positive = observed !== null && new Exact(observed).gt(0);
    const windowTrades = trades.get(time) ?? [];
    const fetch = data.coverage.get(time);
    const wallets = new Map<string, InstanceType<typeof Exact>>();
    for (const trade of windowTrades) {
      wallets.set(trade.wallet, (wallets.get(trade.wallet) ?? new Exact(0)).plus(trade.usd));
    }
    const totalTradeUsd = Array.from(wallets.values()).reduce((sum, usd) => sum.plus(usd), new Exact(0));
    const covered = positive && fetch?.complete === true && totalTradeUsd.gt(0);
    const largest = covered ? Exact.max(...wallets.values()) : null;
    const top = largest?.div(totalTradeUsd) ?? null;
    const rest = largest && largest.times(2).gt(totalTradeUsd) ? totalTradeUsd.minus(largest) : null;
    const usable = covered
      ? (rest ? new Exact(observed!).times(rest).div(totalTradeUsd) : new Exact(observed!)).toString()
      : observed === "0" ? "0" : null;
    const priceCheck: PriceCheck = !candle ? "data_gap"
      : !candle.close || !ceiling || (ticket.ceiling && data.explicitBasisUnknown) ? "price_unavailable"
      : new Exact(candle.close).gt(ceiling) ? "above_ceiling" : "pass";

    const baseLimit = new Exact(observed ?? 0).times(rate).times(USDC_SCALE);
    const guardedLimit = rest ? baseLimit.times(rest).div(totalTradeUsd) : baseLimit;
    const adaptiveLimit = usable === null ? 0n : BigInt(guardedLimit.floor().toFixed(0));
    const adaptive = priceCheck === "pass" ? minimum(adaptiveRemaining, maximum, adaptiveLimit) : 0n;
    const fixed = priceCheck === "pass" ? minimum(fixedRemaining, maximum, fixedSize(budget, windows, index === windows - 1)) : 0n;
    const adaptiveReason: Reason = priceCheck !== "pass" ? priceCheck
      : !positive ? "zero_volume"
      : !covered ? "coverage_incomplete"
      : adaptive > 0n ? "proposed"
      : adaptiveRemaining === 0n ? "budget_used" : "below_base_unit";
    const fixedReason: Reason = priceCheck !== "pass" ? priceCheck
      : fixed > 0n ? "proposed"
      : fixedRemaining === 0n ? "budget_used" : "below_base_unit";
    adaptiveRemaining -= adaptive;
    fixedRemaining -= fixed;

    return {
      time, decisionAt: time + WINDOW, open: candle?.open ?? null, close: candle?.close ?? null,
      observed, usable, priceCheck, topWalletShare: top?.toString() ?? null,
      distinctWallets: covered ? wallets.size : null,
      coverage: !candle ? "gap" as const : !positive ? "empty" as const : covered ? "complete" as const : "unknown" as const,
      coverageReason: positive && !covered ? fetch?.reason ?? "No valid trades in this positive-volume window." : null,
      tradeCount: windowTrades.length, reportedTradeUsd: totalTradeUsd.toString(),
      sample: windowTrades.slice(0, 5),
      adaptive: proposal(adaptive, adaptiveReason, observed, usable),
      fixed: proposal(fixed, fixedReason, observed, usable),
    };
  });

  function summarize(strategy: "adaptive" | "fixed", remaining: bigint) {
    let peak: InstanceType<typeof Exact> | null = null;
    let aboveCap = 0;
    let emptyProposals = 0;
    for (const row of rows) {
      const result = row[strategy];
      if (row.coverage === "empty" && result.amount !== "0") emptyProposals += 1;
      if (result.guarded === null) continue;
      const share = new Exact(result.guarded);
      peak = peak === null ? share : Exact.max(peak, share);
      if (share.gt(rate)) aboveCap += 1;
    }
    return { allocated: (budget - remaining).toString(), unallocated: remaining.toString(),
      peak: peak?.toString() ?? null, aboveCap, emptyProposals };
  }

  return {
    start: data.start, end: data.end, anchor, ceiling, rows, needsCeiling: ceiling === null,
    unassessed: rows.filter(row => row.coverage === "unknown").length,
    adaptive: summarize("adaptive", adaptiveRemaining),
    fixed: summarize("fixed", fixedRemaining),
  };
}

export type Replay = ReturnType<typeof runReplay>;
export type ReplayRow = Replay["rows"][number];
