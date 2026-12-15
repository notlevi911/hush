import "server-only";
import { fixtureReplay } from "@/fixtures/replay";
import { fixtureQuote, fixtureUnits } from "@/fixtures/quotes";
import { minimum, toBase } from "@/lib/hush/amount";
import { closedEdge, IMPACT_LIMIT, MARKETS, SLIPPAGE_BPS, WINDOW } from "@/lib/hush/market";
import { compareSizes } from "@/lib/hush/quotes";
import { deriveCeiling, fixedSize, runReplay, type ReplayData } from "@/lib/hush/replay";
import type { QuotesResponse, ReplayResponse } from "@/lib/hush/responses";
import type { Range, Ticket } from "@/lib/hush/ticket";
import { loadCandles, loadPool, loadTrades } from "./coingecko";
import { ProviderError, providerIssue, requireKey } from "./http";
import { getQuote } from "./jupiter";
import { verifyIssuer } from "./issuer";
import { loadMintUnits } from "./solana";

export function fixtureResult(ticket: Ticket): ReplayResponse {
  return {
    ...runReplay(ticket, fixtureReplay(ticket.windows)), mode: "fixture", market: ticket.market,
    provenance: { label: "Synthetic fixture", historical: false, fetchedAt: null },
    coverageStatus: [], pages: null, reserveUsd: null, reserveFetchedAt: null,
  };
}

export async function replayDesk(ticket: Ticket, interval?: Range): Promise<ReplayResponse> {
  if (ticket.mode === "fixture") return fixtureResult(ticket);
  const market = MARKETS[ticket.market];
  const end = closedEdge();
  const range = interval ?? { start: end - ticket.windows * WINDOW, end };
  requireKey("COINGECKO_API_KEY");
  const [pool] = await Promise.all([loadPool(market), verifyIssuer(market)]);
  const coverageStatus: ReplayResponse["coverageStatus"] = [];
  const [candles, trades, mint] = await Promise.all([
    loadCandles(market, range), loadTrades(market, range),
    loadMintUnits(market, pool.baseDecimals, range.start).catch(error => {
      if (error instanceof ProviderError && error.code === "unit_basis_unknown") throw error;
      coverageStatus.push(providerIssue(error));
      return null;
    }),
  ]);
  if (!mint) throw new ProviderError("unit_basis_unknown", "Solana RPC could not verify this market’s mint units.");
  const replay = runReplay(ticket, { ...range, candles, trades: trades.trades, coverage: trades.coverage,
    explicitBasisUnknown: !mint.verified });
  if (!mint.verified) coverageStatus.push({ code: "unit_basis_unknown", message: ticket.ceiling
    ? "The display-unit basis is unverified. Paper proposals using the explicit ceiling are skipped."
    : "Prices use CoinGecko’s reported unit basis. Agreement with scaled display units is unverified." });
  coverageStatus.push(...trades.issues);
  if (candles[0]?.time !== range.start || candles.at(-1)?.time !== range.end - WINDOW) {
    coverageStatus.push({ code: "coverage_incomplete", message: "CoinGecko did not return both boundary candles." });
  }
  if (replay.unassessed > 0 && !coverageStatus.some(issue => issue.code === "coverage_incomplete")) {
    coverageStatus.push({ code: "coverage_incomplete", message: "Some positive-volume windows have no assessable trade coverage." });
  }
  return {
    ...replay, mode: "live", market: ticket.market, pages: trades.pages, coverageStatus,
    reserveUsd: pool.reserveUsd, reserveFetchedAt: pool.fetchedAt,
    provenance: { label: "CoinGecko historical observation", historical: true, fetchedAt: new Date().toISOString() },
  };
}

export async function quoteDesk(ticket: Ticket): Promise<QuotesResponse> {
  const market = MARKETS[ticket.market];
  const synthetic = ticket.mode === "fixture";
  const budget = toBase(ticket.budget);
  const fixed = minimum(toBase(ticket.maxSlice), fixedSize(budget, ticket.windows, false));
  const issues: QuotesResponse["issues"] = [];
  let units: QuotesResponse["units"] = fixtureUnits;
  let data: ReplayData;
  if (synthetic) {
    const sample = fixtureReplay(6);
    const candle = sample.candles[1];
    data = { start: candle.time, end: candle.time + WINDOW, candles: [candle],
      coverage: sample.coverage, trades: sample.trades };
  } else {
    requireKey("COINGECKO_API_KEY");
    requireKey("JUPITER_API_KEY");
    const end = closedEdge();
    const range = { start: end - WINDOW, end };
    const [pool] = await Promise.all([loadPool(market), verifyIssuer(market)]);
    const [candles, trades, mint] = await Promise.all([
      loadCandles(market, range).catch(error => { issues.push(providerIssue(error)); return []; }),
      loadTrades(market, range),
      loadMintUnits(market, pool.baseDecimals, range.start).catch(error => {
        issues.push(providerIssue(error));
        return null;
      }),
    ]);
    units = mint;
    if (!units?.verified && !issues.some(issue => issue.code === "unit_basis_unknown")) {
      issues.push({ code: "unit_basis_unknown", message: units?.note ?? "The display-unit basis is unavailable." });
    }
    data = { ...range, candles, trades: trades.trades, coverage: trades.coverage };
    issues.push(...trades.issues);
  }

  const candle = data.candles.find(item => item.time === data.start);
  const anchor = candle?.open ?? null;
  const ceiling = deriveCeiling(ticket.ceiling, anchor);
  // An explicit ceiling is in display units. Until the live candle basis is
  // verified, price cannot authorize that candidate size.
  const unverifiedExplicit = Boolean(ticket.ceiling) && !units?.verified;
  const liveReplay = runReplay(ticket, { ...data, explicitBasisUnknown: unverifiedExplicit });
  const row = liveReplay.rows[0];
  const stale = !synthetic && (data.end < closedEdge() || !candle);
  if (stale) issues.push(providerIssue(new ProviderError("stale_window", "The latest fully closed candle is unavailable or has advanced.")));
  if (!stale && row.coverage === "unknown" && !issues.some(issue => issue.code === "coverage_incomplete")) {
    issues.push({ code: "coverage_incomplete", message: row.coverageReason ?? "The live trade coverage is incomplete." });
  }
  const adaptive = stale || unverifiedExplicit ? 0n : BigInt(row.adaptive.amount);
  const comparisons = await compareSizes({ full: budget, fixed, adaptive },
    synthetic ? fixtureQuote : amount => getQuote(market, amount), units, ceiling, Date.now, synthetic);
  const advanced = !synthetic && data.end < closedEdge();
  if (advanced && !stale) issues.push({ code: "stale_window", message: "A newer window closed during the comparison. Refresh for a new comparison." });
  return {
    ...comparisons, mode: ticket.mode, market: ticket.market, basisAt: data.end,
    referencePool: market.pool, anchor, ceiling, ceilingKind: ticket.ceiling ? "explicit" : "relative", units,
    adaptiveReason: stale || advanced ? "stale_window" : unverifiedExplicit ? "unit_basis_unknown" : row.adaptive.reason,
    issues, slippageBps: SLIPPAGE_BPS, impactLimit: IMPACT_LIMIT,
    provenance: { label: synthetic ? "Synthetic quote estimates" : "Live Jupiter quotes · CoinGecko sizing",
      historical: false, fetchedAt: synthetic ? null : new Date().toISOString() },
  };
}
