import "server-only";
import { isAddress } from "@solana/addresses";
import { getBase58Encoder } from "@solana/codecs-strings";
import { z } from "zod";
import { Exact } from "@/lib/hush/amount";
import { WINDOW, USDC_MINT, type Market } from "@/lib/hush/market";
import type { Candle, Coverage, Trade } from "@/lib/hush/replay";
import type { Range } from "@/lib/hush/ticket";
import { PERIODS, type MarketCandle, type MarketSource, type MarketSummary, type MarketTrade, type Period } from "@/lib/hush/workspace";
import { decimalValue, ProviderError, providerIssue, readJson, requireKey, shortCache } from "./http";

const poolSchema = z.object({
  data: z.object({
    attributes: z.object({
      address: z.string(), reserve_in_usd: decimalValue.nullish(),
      base_token_price_usd: decimalValue.nullish(),
      price_change_percentage: z.object({ h24: decimalValue.nullish() }).optional(),
      volume_usd: z.object({ h24: decimalValue.nullish() }).optional(),
    }),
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
    price: normalizePrice(data.attributes.base_token_price_usd ?? null),
    change: data.attributes.price_change_percentage?.h24 == null ? null : new Exact(data.attributes.price_change_percentage.h24).toString(),
    volume: data.attributes.volume_usd?.h24 == null ? null : new Exact(data.attributes.volume_usd.h24).toString(),
  };
}

type Pool = ReturnType<typeof parsePool>;
const cachedPool = shortCache<Pool>(60_000, 2);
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

type Sourced<T> = { value: T; source: MarketSource };

async function publicPoolRead(market: Market, suffix: string, params: Record<string, string>) {
  const url = new URL(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${market.pool}${suffix}`);
  url.search = new URLSearchParams(params).toString();
  return readJson("GeckoTerminal", url);
}

function marketRead<T>(pro: () => Promise<T>, publicRead: () => Promise<T>): Promise<Sourced<T>> {
  return pro().then(value => ({ value, source: "pro" as const })).catch(async error => {
    const fallbackCodes = ["missing_config", "provider_auth", "provider_access", "rate_limited", "provider_unavailable"];
    if (process.env.COINGECKO_PUBLIC_FALLBACK !== "true" || !(error instanceof ProviderError) ||
        !fallbackCodes.includes(error.code)) throw error;
    return { value: await publicRead(), source: "public" };
  });
}

const publicSummary = shortCache<Pool>(120_000, 2);
export async function marketSummary(market: Market): Promise<Sourced<MarketSummary>> {
  const { value: pool, source } = await marketRead(() => loadPool(market),
    () => publicSummary(market.pool, async () => parsePool(
      await publicPoolRead(market, "", { include: "base_token,quote_token,dex" }), market)));
  return {
    source, value: {
      market: market.symbol, price: pool.price, change: pool.change,
      volume: pool.volume, reserve: pool.reserveUsd, updatedAt: Date.parse(pool.fetchedAt),
    },
  };
}

const fullCandle = z.tuple([z.number().int().positive(), decimalValue, decimalValue, decimalValue, decimalValue, decimalValue]);

export function parseMarketCandles(payload: unknown, market: Market, period: Period, now = Date.now()) {
  const parsed = ohlcvSchema.safeParse(payload);
  if (!parsed.success) throw new ProviderError("invalid_provider_data", "CoinGecko returned invalid chart data.");
  if (parsed.data.meta.base.address !== market.mint || parsed.data.meta.quote.address !== USDC_MINT) {
    throw new ProviderError("invalid_market", "The chart does not match the selected market.");
  }
  const { seconds } = PERIODS[period];
  const current = Math.floor(now / 1000 / seconds) * seconds;
  const data = new Map<number, MarketCandle>();
  for (const entry of parsed.data.data.attributes.ohlcv_list) {
    const result = fullCandle.safeParse(entry);
    if (!result.success) continue;
    const [time, ...values] = result.data;
    const [open, high, low, close, volume] = values.map(value => new Exact(value));
    if (time > current || time % seconds !== 0 || !low.gt(0) || volume.lt(0) ||
      high.lt(Exact.max(open, close, low)) || low.gt(Exact.min(open, close))) continue;
    data.set(time, {
      time, open: open.toString(), high: high.toString(), low: low.toString(),
      close: close.toString(), volume: volume.toString(),
    });
  }
  return [...data.values()].sort((a, b) => a.time - b.time);
}

const cachedMarketChart = shortCache<MarketCandle[]>(19_000, 10);
const publicChart = shortCache<MarketCandle[]>(60_000, 10);
export function marketCandles(market: Market, period: Period) {
  const { frame, aggregate } = PERIODS[period];
  const params = { aggregate: String(aggregate), limit: "260", currency: "usd", token: market.mint, include_empty_intervals: "true" };
  const path = `/ohlcv/${frame}`;
  const key = `${market.pool}:${period}`;
  return marketRead(
    () => cachedMarketChart(key, async () => parseMarketCandles(await cg(market, path, params), market, period)),
    () => publicChart(key, async () => parseMarketCandles(await publicPoolRead(market, path, params), market, period)),
  );
}

const marketTrade = z.object({
  id: z.string().min(1).max(512),
  attributes: z.object({
    block_timestamp: z.string().datetime({ offset: true }), volume_in_usd: decimalValue,
    from_token_address: z.string(), to_token_address: z.string(),
    price_from_in_usd: decimalValue.nullish(), price_to_in_usd: decimalValue.nullish(), tx_hash: z.string().nullish(),
  }),
});

export function parseMarketTrades(payload: unknown, market: Market, now = Date.now()) {
  const page = z.object({ data: z.array(z.unknown()).max(300) }).safeParse(payload);
  if (!page.success) throw new ProviderError("invalid_provider_data", "CoinGecko returned invalid recent trades.");
  const byId = new Map<string, MarketTrade>();
  for (const entry of page.data.data) {
    const result = marketTrade.safeParse(entry);
    if (!result.success) continue;
    const { id, attributes: a } = result.data;
    const side = a.from_token_address === USDC_MINT && a.to_token_address === market.mint ? "buy"
      : a.from_token_address === market.mint && a.to_token_address === USDC_MINT ? "sell" : null;
    const price = normalizePrice((side === "buy" ? a.price_to_in_usd : a.price_from_in_usd) ?? null);
    const usd = new Exact(a.volume_in_usd);
    const time = Date.parse(a.block_timestamp);
    if (!side || !price || usd.lte(0) || time > now || byId.has(id)) continue;
    byId.set(id, { id, time, side, price, usd: usd.toString(),
      signature: a.tx_hash && isSignature(a.tx_hash) ? a.tx_hash : undefined });
  }
  return [...byId.values()].sort((a, b) => b.time - a.time).slice(0, 50);
}

const cachedRecent = shortCache<MarketTrade[]>(18_000, 2);
const publicRecent = shortCache<MarketTrade[]>(60_000, 2);
export const recentTrades = (market: Market) => marketRead(
  () => cachedRecent(market.pool, async () => parseMarketTrades(await cg(market, "/trades", {}), market)),
  () => publicRecent(market.pool, async () => parseMarketTrades(await publicPoolRead(market, "/trades", {}), market)),
);
