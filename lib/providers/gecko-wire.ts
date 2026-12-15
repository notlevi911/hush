import "server-only";
import { getBase58Encoder } from "@solana/codecs-strings";
import { z } from "zod";
import { Exact } from "@/lib/hush/amount";
import { MARKETS, type MarketId } from "@/lib/hush/market";
import type { FeedEvent, FlowWindow } from "@/lib/hush/market-feed";
import { PERIODS, type Period } from "@/lib/hush/workspace";
import { decimalValue } from "./http";

const marketByPool = new Map<string, MarketId>(Object.values(MARKETS).map(market => [market.pool, market.symbol]));
const identity = z.object({ n: z.literal("solana"), pa: z.string() });
const interval = z.enum(["5m", "15m", "1h", "4h", "1d"]);
const candleFrame = identity.extend({
  ch: z.literal("G3"), i: interval, to: z.literal("base"),
  o: decimalValue, h: decimalValue, l: decimalValue, c: decimalValue, v: decimalValue, t: z.number().int().positive(),
});
const tradeFrame = identity.extend({
  c: z.literal("G2"), tx: z.string().min(1).max(100), ty: z.enum(["b", "s"]),
  pu: decimalValue, vo: decimalValue, t: z.number().int().positive(), to: decimalValue.optional(), toq: decimalValue.optional(),
});
const flowWindow = z.object({
  b: z.number().int().nonnegative(), s: z.number().int().nonnegative(), bvo: decimalValue, svo: decimalValue,
});
const flowFrame = identity.extend({ c: z.literal("G5"), m5: flowWindow, h24: flowWindow, t: z.number().int().positive() });
const base58 = getBase58Encoder();

export function validSignature(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value) && base58.encode(value).length === 64;
}

function volumeWindow(data: z.infer<typeof flowWindow>): FlowWindow | null {
  const buy = new Exact(data.bvo);
  const sell = new Exact(data.svo);
  return buy.gte(0) && sell.gte(0)
    ? { buys: data.b, sells: data.s, buyVolume: buy.toString(), sellVolume: sell.toString() } : null;
}

export function decodeMarketEvent(value: unknown, now = Date.now()): Exclude<FeedEvent, { type: "status" }> | null {
  const location = identity.safeParse(value);
  if (!location.success) return null;
  const market = marketByPool.get(location.data.pa);
  if (!market) return null;
  const bar = candleFrame.safeParse(value);
  if (bar.success) {
    const { i, t } = bar.data;
    const period: Period = i === "1d" ? "1D" : i;
    const { seconds } = PERIODS[period];
    const [open, high, low, close, volume] = [bar.data.o, bar.data.h, bar.data.l, bar.data.c, bar.data.v].map(item => new Exact(item));
    if (t * 1000 > now + 5000 || t % seconds || !low.gt(0) || volume.lt(0)
      || high.lt(Exact.max(open, close, low)) || low.gt(Exact.min(open, close))) return null;
    return { type: "candle", market, period, candle: { time: t, open: open.toString(), high: high.toString(),
      low: low.toString(), close: close.toString(), volume: volume.toString() } };
  }

  const swap = tradeFrame.safeParse(value);
  if (swap.success) {
    const { t, tx, ty, pu, vo, to, toq } = swap.data;
    const time = t < 1e12 ? t * 1000 : t;
    const price = new Exact(pu);
    const usd = new Exact(vo);
    if (time > now + 5000 || price.lte(0) || usd.lte(0) || !validSignature(tx)) return null;
    return { type: "trade", market, trade: {
      // A single Solana transaction can contain multiple swaps at the same pool.
      id: `${tx}:${ty}:${time}:${to ?? ""}:${toq ?? ""}:${usd}`,
      time, side: ty === "b" ? "buy" : "sell", price: price.toString(), usd: usd.toString(), signature: tx,
    } };
  }

  const stats = flowFrame.safeParse(value);
  if (!stats.success) return null;
  const short = volumeWindow(stats.data.m5);
  const day = volumeWindow(stats.data.h24);
  const time = stats.data.t * 1000;
  return short && day && time <= now + 5000 ? { type: "flow", market, flow: { short, day, time } } : null;
}
