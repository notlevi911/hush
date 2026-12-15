import "server-only";
import { isAddress } from "@solana/addresses";
import { getBase58Encoder } from "@solana/codecs-strings";
import { z } from "zod";
import { Exact } from "@/lib/hush/amount";
import { WINDOW, USDC_MINT, type Market } from "@/lib/hush/market";
import type { Candle, Coverage, Trade } from "@/lib/hush/replay";
import type { Range } from "@/lib/hush/ticket";
import { decimalValue, ProviderError, providerIssue, readJson, requireKey, shortCache } from "./http";

const poolSchema = z.object({
  data: z.object({
    attributes: z.object({ address: z.string(), reserve_in_usd: decimalValue.nullish() }),
    relationships: z.object({
      base_token: z.object({ data: z.object({ id: z.string() }) }),
      quote_token: z.object({ data: z.object({ id: z.string() }) }),
      dex: z.object({ data: z.object({ id: z.string() }) }),
    }),
  }),
  included: z.array(z.object({
    id: z.string(), type: z.string(), attributes: z.object({
      address: z.string().optional(), decimals: z.number().int().nonnegative().optional(), symbol: z.string().optional(),
    }),
  })),
});

const ohlcvSchema = z.object({
  data: z.object({ attributes: z.object({ ohlcv_list: z.array(z.unknown()).max(1000) }) }),
  meta: z.object({ base: z.object({ address: z.string() }), quote: z.object({ address: z.string() }) }),
});
const candleSchema = z.tuple([z.number().int(), decimalValue.nullable(), z.unknown(),
  z.unknown(), decimalValue.nullable(), decimalValue]);
const tradesPage = z.object({
  data: z.array(z.unknown()).max(300),
  meta: z.object({ next_cursor: z.string().min(1).max(4096).nullable() }),
});
const tradeFields = z.object({
  id: z.string().min(1).max(512),
  attributes: z.object({
    block_timestamp: z.string().datetime({ offset: true }),
    volume_in_usd: decimalValue,
    tx_from_address: z.string().trim().refine(isAddress),
    tx_hash: z.string().nullish(),
  }),
});

const reportedTime = z.object({ attributes: z.object({ block_timestamp: z.string().datetime({ offset: true }) }) });
const base58 = getBase58Encoder();
const asTimestamp = (s: string) => Date.parse(s) / 1000;
const normalizePrice = (value: number | string | null) =>
  value !== null && new Exact(value).gt(0) ? new Exact(value).toString() : null;

function isSignature(value: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{64,88}$/.test(value) && base58.encode(value).length === 64;
}

async function cg(market: Market, suffix: string, params: Record<string, string>, signal?: AbortSignal) {
  const url = new URL(`https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/${market.pool}${suffix}`);
  url.search = new URLSearchParams(params).toString();
  return readJson("CoinGecko", url, { headers: { "x-cg-pro-api-key": requireKey("COINGECKO_API_KEY") }, signal });
}

export function parsePool(payload: unknown, market: Market) {
  const parsed = poolSchema.safeParse(payload);
  if (!parsed.success) throw new ProviderError("invalid_provider_data", "CoinGecko returned invalid pool metadata.");
  const { data, included } = parsed.data;
  const { base_token, quote_token, dex } = data.relationships;
  const base = included.find(token => token.type === "token" && token.id === base_token.data.id)?.attributes;
  const quote = included.find(token => token.type === "token" && token.id === quote_token.data.id)?.attributes;
  if (data.attributes.address !== market.pool || base?.address !== market.mint ||
      quote?.address !== USDC_MINT || quote.decimals !== 6 || quote.symbol !== "USDC" ||
      base.decimals === undefined || dex.data.id !== "raydium-clmm") {
    throw new ProviderError("invalid_market", "The pool metadata failed mint, orientation, denomination or venue verification.");
  }
  const reserve = data.attributes.reserve_in_usd;
  return {
    baseDecimals: base.decimals, dex: "Raydium CLMM",
    reserveUsd: reserve != null && new Exact(reserve).gte(0) ? new Exact(reserve).toString() : null,
    fetchedAt: new Date().toISOString(),
  };
}

type Pool = ReturnType<typeof parsePool>;
const cachedPool = shortCache<Pool>(120_000, 2);
export const loadPool = (market: Market) => cachedPool(market.pool, async () =>
  parsePool(await cg(market, "", { include: "base_token,quote_token,dex", include_composition: "true" }), market));

export function parseCandles(payload: unknown, market: Market, range: Range): Candle[] {
  const parsed = ohlcvSchema.safeParse(payload);
  if (!parsed.success) throw new ProviderError("invalid_provider_data", "CoinGecko returned invalid candle data.");
  const { meta, data } = parsed.data;
  if (meta.base.address !== market.mint || meta.quote.address !== USDC_MINT) {
    throw new ProviderError("invalid_market", "CoinGecko returned candles for a different token pair.");
  }
  const candles = new Map<number, Candle>();
  const ambiguous = new Set<number>();
  for (const raw of data.attributes.ohlcv_list) {
    const row = candleSchema.safeParse(raw);
    if (!row.success) continue;
    const [time, open, , , close, volume] = row.data;
    if (time % WINDOW !== 0 || time < range.start || time >= range.end || new Exact(volume).lt(0)) continue;
    const candle = { time, open: normalizePrice(open), close: normalizePrice(close), volume: new Exact(volume).toString() };
    const previous = candles.get(time);
    if (previous && JSON.stringify(previous) !== JSON.stringify(candle)) ambiguous.add(time);
    candles.set(time, candle);
  }
  return Array.from(candles.values()).filter(candle => !ambiguous.has(candle.time)).sort((a, b) => a.time - b.time);
}

const cachedCandles = shortCache<Candle[]>(30_000, 32, rows => rows.length > 0);
export function loadCandles(market: Market, range: Range) {
  return cachedCandles(`${market.pool}:${range.start}:${range.end}`, async () => parseCandles(
    await cg(market, "/ohlcv/minute", {
      aggregate: "5", currency: "usd", include_empty_intervals: "true",
      before_timestamp: String(range.end), limit: String((range.end - range.start) / WINDOW + 2), token: market.mint,
    }), market, range));
}

const MAX_PAGES = 6;
type TradeRead = {
  trades: Trade[];
  coverage: Map<number, Coverage>;
  issue: ReturnType<typeof providerIssue> | null;
  pages: number;
};

export async function readTrades(
  range: Range,
  page: (cursor: string | null) => Promise<unknown>,
  maxPages = MAX_PAGES,
): Promise<TradeRead> {
  const seenCursors = new Set<string>();
  const trades = new Map<string, Trade>();
  const invalid = new Set<number>();
  const bucket = (time: number) => Math.floor(time / WINDOW) * WINDOW;
  let unknownRowTime = false;
  let cursor: string | null = null;
  let exhausted = false;
  let pages = 0;
  let issue: TradeRead["issue"] = null;

  try {
    while (pages < maxPages) {
      const parsed = tradesPage.safeParse(await page(cursor));
      if (!parsed.success) throw new ProviderError("invalid_provider_data", "CoinGecko returned invalid trade pagination data.");
      pages += 1;
      for (const raw of parsed.data.data) {
        const timestamp = reportedTime.safeParse(raw);
        if (!timestamp.success) { unknownRowTime = true; continue; }
        const time = asTimestamp(timestamp.data.attributes.block_timestamp);
        if (time < range.start || time >= range.end) continue;
        const valid = tradeFields.safeParse(raw);
        if (!valid.success || new Exact(valid.data.attributes.volume_in_usd).lte(0)) {
          invalid.add(bucket(time));
          continue;
        }
        const { id, attributes: attrs } = valid.data;
        const trade: Trade = {
          id, time, wallet: attrs.tx_from_address, usd: new Exact(attrs.volume_in_usd).toString(),
          signature: attrs.tx_hash && isSignature(attrs.tx_hash) ? attrs.tx_hash : undefined,
        };
        const previous = trades.get(id);
        if (previous && JSON.stringify(previous) !== JSON.stringify(trade)) {
          invalid.add(bucket(previous.time));
          invalid.add(bucket(time));
        } else trades.set(id, trade);
      }
      cursor = parsed.data.meta.next_cursor;
      if (cursor === null) { exhausted = true; break; }
      if (seenCursors.has(cursor)) break;
      seenCursors.add(cursor);
    }
  } catch (error) {
    issue = providerIssue(error);
  }
  if (!issue && (!exhausted || unknownRowTime || invalid.size > 0)) {
    issue = { code: "coverage_incomplete", message: !exhausted
      ? "CoinGecko trade pagination did not reach the final page."
      : "Some CoinGecko trades have incomplete or conflicting fields." };
  }
  // Only explicit cursor exhaustion proves a successful range read. Bad rows with
  // valid timestamps affect their own bucket. An undated row could affect any bucket.
  const coverage = new Map<number, Coverage>();
  for (let time = range.start; time < range.end; time += WINDOW) {
    const complete = exhausted && !unknownRowTime && !invalid.has(time);
    coverage.set(time, { complete, reason: complete ? undefined : issue?.message });
  }
  return { coverage, trades: Array.from(trades.values()), issue, pages };
}

const cachedTrades = shortCache<TradeRead>(45_000, 64, value => value.issue === null);

export async function loadTrades(market: Market, range: Range) {
  const ranges: Range[] = [];
  for (let start = range.start; start < range.end; start += 7200) {
    ranges.push({ start, end: Math.min(start + 7200, range.end) });
  }
  const signal = AbortSignal.timeout(13_000);
  const chunks = await Promise.all(ranges.map(chunk => cachedTrades(
    `${market.pool}:${chunk.start}:${chunk.end}`, () => readTrades(chunk, cursor => cg(market, "/trades/range", {
      // The range endpoint accepts UTC minute precision for ISO inputs.
      from: new Date(chunk.start * 1000).toISOString().slice(0, 16),
      to: new Date(chunk.end * 1000).toISOString().slice(0, 16),
      per_page: "300", include_anomalous: "true", ...(cursor ? { cursor } : {}),
    }, signal)))));
  return {
    trades: chunks.flatMap(chunk => chunk.trades).sort((a, b) => b.time - a.time),
    coverage: new Map(chunks.flatMap(chunk => Array.from(chunk.coverage))),
    pages: chunks.reduce((total, chunk) => total + chunk.pages, 0),
    issues: Array.from(new Map(chunks.flatMap(({ issue }) => issue ? [[issue.code, issue] as const] : [])).values()),
  };
}
