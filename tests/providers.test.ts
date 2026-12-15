import { afterEach, expect, it, vi } from "vitest";
import { MARKETS, USDC_MINT } from "@/lib/hush/market";
import { compareSizes, evaluateQuote, type QuoteAttempt } from "@/lib/hush/quotes";
import { parseCandles, parsePool, readTrades } from "@/lib/providers/coingecko";
import { readJson } from "@/lib/providers/http";
import { parseOrder } from "@/lib/providers/jupiter";
import { parseMintUnits } from "@/lib/providers/solana";

const market = MARKETS.COINx;
const start = 1_800_000_000;
const end = start + 600;
const range = { start, end };
const amount = 10_000_000n;
const now = 1_800_000_010_000;

afterEach(() => vi.unstubAllGlobals());

function rawTrade(id: string, time: number, usd: string | null = "20", wallet: string = market.mint) {
  return { id, attributes: { volume_in_usd: usd, tx_from_address: wallet,
    block_timestamp: new Date(time * 1000).toISOString(), tx_hash: "1".repeat(64) } };
}
const page = (data: unknown[], next_cursor: string | null) => ({ data, meta: { next_cursor } });

it("requires both exact pool mints, orientation and venue", () => {
  const tagged = (address: string) => `solana_${address}`;
  const payload = {
    data: { attributes: { address: market.pool, reserve_in_usd: "20.62" }, relationships: {
      base_token: { data: { id: tagged(market.mint) } }, quote_token: { data: { id: tagged(USDC_MINT) } },
      dex: { data: { id: "raydium-clmm" } },
    } },
    included: [
      { type: "token", id: tagged(market.mint), attributes: { address: market.mint, decimals: 8 } },
      { type: "token", id: tagged(USDC_MINT), attributes: { address: USDC_MINT, decimals: 6, symbol: "USDC" } },
    ],
  };
  expect(parsePool(payload, market)).toMatchObject({ baseDecimals: 8, reserveUsd: "20.62" });
  payload.data.relationships.dex.data.id = "other";
  expect(() => parsePool(payload, market)).toThrow(/orientation/);
});

it("sorts completed candles and preserves explicit zeroes", () => {
  const meta = { base: { address: market.mint }, quote: { address: USDC_MINT } };
  const list = [end, start + 300, start, start - 300].map(t => [t, 10, 10, 10, 10, t === start ? 0 : 80]);
  const parsed = parseCandles({ data: { attributes: { ohlcv_list: list } }, meta }, market, range);
  expect(parsed).toEqual([
    { time: start, open: "10", close: "10", volume: "0" },
    { time: start + 300, open: "10", close: "10", volume: "80" },
  ]);
});

it("follows cursors, deduplicates provider IDs and keeps separate swaps sharing a signature", async () => {
  const first = rawTrade("first", start);
  const load = vi.fn().mockResolvedValueOnce(page([first, rawTrade("before", start - 1)], "next"))
    .mockResolvedValueOnce(page([first, rawTrade("second", start + 299), rawTrade("exclusive", end)], null));
  const result = await readTrades(range, load);
  expect(load.mock.calls).toEqual([[null], ["next"]]);
  expect(result.trades.map(trade => trade.id)).toEqual(["first", "second"]);
  expect(result.trades.map(trade => trade.signature)).toEqual(Array(2).fill("1".repeat(64)));
  expect(result.coverage.get(start)?.complete).toBe(true);
});

it("marks affected coverage when a cursor loops, a limit is reached or a row is invalid", async () => {
  const loop = await readTrades(range, async () => page([rawTrade("one", start)], "repeat"));
  expect(loop.pages).toBe(2);
  expect(loop.coverage.get(start)?.complete).toBe(false);
  expect(loop.issue?.code).toBe("coverage_incomplete");
  const cap = await readTrades(range, async () => page([], "next"), 1);
  expect(cap.coverage.get(start)?.complete).toBe(false);
  const invalid = await readTrades(range, async () => page([
    rawTrade("missing-amount", start, null), rawTrade("missing-wallet", start + 1, "20", "bad!"),
    rawTrade("good", start + 320),
  ], null));
  expect(invalid.coverage.get(start)?.complete).toBe(false);
  expect(invalid.coverage.get(start + 300)?.complete).toBe(true);
});

it.each([[401, "provider_auth"], [403, "provider_access"], [429, "rate_limited"]])("classifies provider HTTP %i without leaking the response", async (status, code) => {
  vi.stubGlobal("fetch", async () => Response.json({ error: "private upstream text" }, { status }));
  await expect(readJson("CoinGecko", "https://example.com")).rejects.toMatchObject({ code });
});

const units = { decimals: 2, multiplier: "2", verified: true, note: "test" };
function quoteBody(impact = "-0.5") {
  return {
    inputMint: USDC_MINT, outputMint: market.mint, inAmount: amount.toString(), outAmount: "340",
    otherAmountThreshold: "250", swapMode: "ExactIn", slippageBps: 50, priceImpact: impact,
    routePlan: [{ swapInfo: { ammKey: market.pool, label: "Raydium" } }], expireAt: null,
  };
}
function quoteAttempt(impact = "-0.5"): QuoteAttempt {
  return { amount: amount.toString(), quote: parseOrder(quoteBody(impact), market, amount, now, now).quote, issue: null };
}

it("rejects expired, invalid, mismatched and wallet-bearing orders", () => {
  const body = quoteBody();
  expect(() => parseOrder({ ...body, expireAt: new Date(now).toISOString() }, market, amount, now, now)).toThrow(/expired/);
  expect(() => parseOrder({ ...body, otherAmountThreshold: "0" }, market, amount, now, now)).toThrow(/invalid/);
  expect(() => parseOrder({ ...body, inAmount: "1" }, market, amount, now, now)).toThrow(/mismatched/);
  expect(() => parseOrder({ ...body, transaction: "signed-data" }, market, amount, now, now)).toThrow(/invalid/);
  expect(() => parseOrder({ error: "No routes found" }, market, amount, now, now)).toThrow(/no route/);
});

it("uses the signed impact magnitude and converts quote minimum output into scaled display units", () => {
  expect(evaluateQuote(quoteAttempt(), units, "2", now)).toMatchObject({
    status: "pass", impactPass: true, pricePass: true, effectivePrice: "2", minimumDisplay: "5",
  });
  expect(evaluateQuote(quoteAttempt("-0.501"), units, "2", now)).toMatchObject({ impactPass: false, pricePass: true });
  expect(evaluateQuote(quoteAttempt(), units, "1.99", now)).toMatchObject({ impactPass: true, pricePass: false });
  expect(evaluateQuote(quoteAttempt(), { ...units, verified: false }, "2", now)).toMatchObject({ status: "unavailable", pricePass: null });
  expect(evaluateQuote(quoteAttempt(), units, "2", now + 30_000).status).toBe("unavailable");
});

it("reads mint decimals and selects the active multiplier at the Solana activation timestamp", () => {
  const owner = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
  const mint = (program: string, decimals: number, extensions = []) => ({ owner: program, executable: false,
    data: { parsed: { type: "mint", info: { decimals, isInitialized: true, extensions } } } });
  const payload = { result: { value: [
    { ...mint(owner, 8), data: { parsed: { type: "mint", info: { decimals: 8, isInitialized: true, extensions: [
      { extension: "scaledUiAmountConfig", state: { multiplier: "1", newMultiplier: "1.25", newMultiplierEffectiveTimestamp: 100 } },
    ] } } } },
    mint("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", 6),
  ] } };
  expect(parseMintUnits(payload, 8, 90, 99)).toMatchObject({ decimals: 8, multiplier: "1", verified: false });
  expect(parseMintUnits(payload, 8, 90, 100)).toMatchObject({ decimals: 8, multiplier: "1.25", verified: false });
});

it("deduplicates simultaneous sizes and bounds impact retries while preserving all attempts", async () => {
  const get = vi.fn(async (size: bigint) => ({
    ...quoteAttempt("-3"), amount: size.toString(),
  }));
  const comparison = await compareSizes({ full: 128n, fixed: 128n, adaptive: 64n }, get, units, "3", () => now);
  expect(get.mock.calls.map(([size]) => size)).toEqual([128n, 64n, 32n, 16n, 8n]);
  expect(comparison.adaptive.map(attempt => attempt.amount)).toEqual(["64", "32", "16", "8"]);
  const priceOnly = vi.fn(async () => quoteAttempt());
  const price = await compareSizes({ full: amount, fixed: amount, adaptive: amount }, priceOnly, units, "1", () => now);
  expect(price.adaptive).toHaveLength(1);
});
