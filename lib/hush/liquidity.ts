import { Exact, USDC_SCALE } from "./amount";
import type { Trade } from "./replay";

export function guardedVolume(observed: string | null, trades: Trade[], complete: boolean) {
  const wallets = new Map<string, InstanceType<typeof Exact>>();
  const seen = new Set<string>();
  let count = 0;
  for (const trade of trades) {
    if (seen.has(trade.id)) continue;
    seen.add(trade.id);
    count += 1;
    wallets.set(trade.wallet, (wallets.get(trade.wallet) ?? new Exact(0)).plus(trade.usd));
  }
  const tradeUsd = [...wallets.values()].reduce((sum, value) => sum.plus(value), new Exact(0));
  const positive = observed !== null && new Exact(observed).gt(0);
  const covered = positive && complete && tradeUsd.gt(0);
  const largest = covered ? Exact.max(...wallets.values()) : null;
  const remainder = largest && largest.times(2).gt(tradeUsd) ? tradeUsd.minus(largest) : null;
  const usable = covered
    ? (remainder ? new Exact(observed!).times(remainder).div(tradeUsd) : new Exact(observed!)).toString()
    : observed === "0" ? "0" : null;
  return {
    positive, covered, usable, remainder, tradeUsd, count,
    wallets: covered ? wallets.size : null,
    top: largest?.div(tradeUsd).toString() ?? null,
  };
}

export function participationUnits(observed: string | null, guarded: ReturnType<typeof guardedVolume>, participation: string) {
  if (guarded.usable === null) return 0n;
  const base = new Exact(observed ?? 0).times(participation).div(100).times(USDC_SCALE);
  return BigInt((guarded.remainder ? base.times(guarded.remainder).div(guarded.tradeUsd) : base).floor().toFixed(0));
}
