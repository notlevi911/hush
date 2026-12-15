import { describe, expect, it } from "vitest";
import { MARKETS, USDC_MINT } from "@/lib/hush/market";
import { mergeCandles, mergeTrades } from "@/lib/hush/market-feed";
import type { MarketTrade } from "@/lib/hush/workspace";
import { parseVenues } from "@/lib/providers/gecko-venues";
import { decodeMarketEvent } from "@/lib/providers/gecko-wire";

const market = MARKETS.NVDAx;
const time = 1_797_336_000;
const source = { n: "solana", pa: market.pool };
const candle = { ...source, ch: "G3", i: "5m", to: "base", o: 123, h: 125, l: 122, c: 124, v: 1600, t: time };
const clock = time * 1000 + 10000;
const signature = "1".repeat(64);

describe("CoinGecko WebSocket data", () => {
  it("decodes verified pool candles and rejects incorrect markets, orientations or OHLC", () => {
    expect(decodeMarketEvent(candle, clock)).toMatchObject({
      type: "candle", market: "NVDAx", period: "5m", candle: { time, close: "124", volume: "1600" },
    });
    for (const wrong of [{ n: "ethereum" }, { pa: market.mint }, { to: "quote" }, { h: 120 }, { t: time + 300 }]) {
      expect(decodeMarketEvent({ ...candle, ...wrong }, clock)).toBeNull();
    }
  });
  it("reads trade and pool stats streams, keeping trade identities distinct within a transaction", () => {
    const trade = { ...source, c: "G2", tx: signature, ty: "b", pu: 124, vo: 1240, t: clock, to: 10, toq: 1240 };
    const a = decodeMarketEvent(trade, clock);
    const b = decodeMarketEvent({ ...trade, to: 8, vo: 992 }, clock);
    expect(a).toMatchObject({ type: "trade", trade: { signature, time: clock, side: "buy", usd: "1240" } });
    expect(a?.type === "trade" && b?.type === "trade" && a.trade.id !== b.trade.id).toBe(true);
    expect(decodeMarketEvent({ ...trade, tx: "wrong" }, clock)).toBeNull();
    const row = { b: 4, s: 7, bvo: 1230, svo: 3210 };
    expect(decodeMarketEvent({ ...source, c: "G5", m5: row, h24: row, t: time }, clock)).toMatchObject({
      type: "flow", flow: { short: { buys: 4, sells: 7, buyVolume: "1230", sellVolume: "3210" } },
    });
  });
});

it("keeps REST history while giving a more complete live bar priority", () => {
  const sample = { time, open: "12", high: "14", low: "11", close: "12", volume: "100" };
  const older = { ...sample, time: time - 300 };
  const live = { ...sample, close: "13", volume: "120" };
  expect(mergeCandles([older, sample], [live])).toEqual([older, live]);
  expect(mergeCandles([older, live], [sample])).toEqual([older, live]);
});

it("uses one-to-one trade matching across REST and the live stream", () => {
  const sample: MarketTrade = { id: "rest", time: clock, side: "buy", price: "124", usd: "200.12345678", signature };
  const firstLive = { ...sample, id: "stream", time: clock + 750, usd: "200.12345598" };
  const other = { ...firstLive, id: "second swap" };
  expect(mergeTrades([sample], [firstLive, other])).toEqual([other, sample]);
});

it("includes only verified Solana USDC pools and normalizes reversed asset quotes", () => {
  const rel = (id: string) => ({ data: { id } });
  const alternative = MARKETS.COINx.pool;
  const row = (address: string, base: string, quote: string) => ({
    id: `solana_${address}`,
    attributes: { address, base_token_price_usd: "124", quote_token_price_usd: "125", reserve_in_usd: "10000" },
    relationships: { base_token: rel(`solana_${base}`), quote_token: rel(`solana_${quote}`), dex: rel("raydium-clmm") },
  });
  const pools = parseVenues({ data: [row(market.pool, market.mint, USDC_MINT),
    row(alternative, USDC_MINT, market.mint), row(MARKETS.COINx.mint, market.mint, MARKETS.COINx.mint)] }, market);
  expect(pools).toHaveLength(2);
  expect(pools[0]).toMatchObject({ reference: true, price: "124" });
  expect(pools[1]).toMatchObject({ reference: false, price: "125" });
});
