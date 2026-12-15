import { Exact } from "@/lib/hush/amount";
import { WINDOW } from "@/lib/hush/market";
import type { Candle, Coverage, ReplayData, Trade } from "@/lib/hush/replay";

export const FIXTURE_START = Date.UTC(2026, 10, 12, 8) / 1000;
const samples = [
  ["4000", "128.10", ["0.40", "0.30", "0.20", "0.10"]],
  ["900", "128.20", ["0.40", "0.30", "0.20", "0.10"]],
  ["0", "128.20", []],
  ["6000", "128.40", ["0.70", "0.20", "0.10"]],
  ["8000", "129.50", ["0.40", "0.30", "0.20", "0.10"]],
  ["12000", "128.90", ["0.40", "0.30", "0.20", "0.10"]],
] as const;

export function fixtureReplay(windows: number): ReplayData {
  const candles: Candle[] = [];
  const trades: Trade[] = [];
  const coverage = new Map<number, Coverage>();
  for (let index = 0; index < windows; index += 1) {
    const time = FIXTURE_START + index * WINDOW;
    if (index > 5 && index % 47 === 30) continue;

    const [sampleVolume, sampleClose, weights] = samples[index % samples.length];
    const wave = Math.sin(index * 0.23) * 2_400 + Math.cos(index * 0.41) * 1_750;
    const volume = index < 6 ? sampleVolume
      : index % 19 === 0 ? "0" : String(Math.max(120, Math.round(Number(sampleVolume) + 2_600 + wave)));
    const close = index < 6 ? sampleClose
      : (128.62 + Math.sin(index * 0.19) * 0.64 + Math.cos(index * 0.57) * 0.25).toFixed(2);
    candles.push({ time, open: index === 0 ? "128" : candles.at(-1)!.close, close, volume });

    const complete = index < 6 || index % 41 !== 24;
    coverage.set(time, complete ? { complete } : { complete, reason: "Synthetic incomplete trade page." });
    const distribution = weights.length ? weights : ["0.30", "0.30", "0.20", "0.20"];
    if (volume !== "0") distribution.forEach((weight, wallet) => trades.push({
      time: time + 19 * (wallet + 1), id: `sample-${index + 1}-${wallet + 1}`,
      wallet: `Fixture wallet ${wallet + 1}`, usd: new Exact(volume).times(weight).toString(),
    }));
  }
  return { start: FIXTURE_START, end: FIXTURE_START + windows * WINDOW, candles, trades, coverage };
}
