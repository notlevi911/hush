import "server-only";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { Exact, fromBase, toBase } from "@/lib/hush/amount";
import { MARKET_IDS, MARKETS, type Market } from "@/lib/hush/market";
import { cashPerToken, displayAmount, pricePass, rawToken, type QuoteInput } from "@/lib/hush/order";
import { QUOTE_TTL } from "@/lib/hush/quotes";
import type { PaperQuote, Portfolio, Valuation } from "@/lib/hush/workspace";
import { ProviderError, providerIssue, shortCache } from "./http";
import { verifyIssuer } from "./issuer";
import { getSpotQuote } from "./jupiter";
import { store } from "./paper-store";
import { currentBlockHeight, loadMintUnits } from "./solana";

const COOKIE = "hush_paper";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export async function session(request: Request) {
  const jar = await cookies();
  const existing = jar.get(COOKIE)?.value;
  if (existing && UUID.test(existing)) return existing;
  const id = randomUUID();
  jar.set(COOKIE, id, {
    httpOnly: true, sameSite: "strict", secure: new URL(request.url).protocol === "https:",
    path: "/", maxAge: 60 * 60 * 24 * 365,
  });
  return id;
}

export function validateWrite(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return false;
  const site = request.headers.get("sec-fetch-site");
  if (site === "same-origin") return true;
  if (site && site !== "none") return false;
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const target = new URL(request.url);
  // Next can normalize request.url to localhost even when the client used a different host alias.
  const host = request.headers.get("host") ?? target.host;
  return origin === target.origin || origin === `${target.protocol}//${host}`;
}

async function mintUnits(market: Market) {
  const [units] = await Promise.all([
    loadMintUnits(market, undefined, Math.floor(Date.now() / 1000)),
    verifyIssuer(market),
  ]);
  return units;
}

const portfolioUnits = shortCache<Awaited<ReturnType<typeof mintUnits>>>(20_000, MARKET_IDS.length);

export async function previewPaper(account: string, input: QuoteInput): Promise<PaperQuote> {
  const market = MARKETS[input.market];
  const units = await mintUnits(market);
  const buy = input.side === "buy";
  const db = store();
  if (buy && (new Exact(input.amount).decimalPlaces() > 6 || new Exact(input.amount).gt("100000"))) {
    throw new ProviderError("order_blocked", "Enter up to 100,000 USDC with at most six decimal places.", 400);
  }
  const balance = buy ? db.balance(account).cash
    : db.holdings(account).find(position => position.market === input.market)?.raw ?? "0";
  // Full-balance sales use the precise held integer even when its display quantity was rounded for the ticket.
  const amount = buy ? toBase(input.amount) : input.all ? BigInt(balance) : rawToken(input.amount, units);
  if (amount <= 0n) throw new ProviderError("order_blocked", "Enter an amount above one base unit.", 400);
  if (amount > BigInt(balance)) throw new ProviderError("insufficient_balance", "The order exceeds your paper balance.", 409);

  const { quote, blockLimit, slippageBps } = await getSpotQuote(market, input.side, amount);
  const minimum = BigInt(quote.minimumOut);
  const cash = buy ? amount : minimum;
  const quantity = buy ? minimum : amount;
  const blocks = [];
  const impact = new Exact(quote.impact).abs();
  if (impact.gt(input.maxImpact)) blocks.push("Quoted price impact exceeds your maximum.");
  if (!pricePass(input.side, cash, quantity, units, input.limit)) {
    blocks.push(buy ? "Worst quoted price exceeds your maximum buy price." : "Worst quoted price is below your minimum sell price.");
  }
  const displayOutput = (raw: string) => buy ? displayAmount(raw, units).toString() : fromBase(raw).toString();
  const preview = {
    id: randomUUID(), market: input.market, side: input.side, inputRaw: amount.toString(),
    input: buy ? fromBase(amount).toString() : displayAmount(amount, units).toString(),
    expected: displayOutput(quote.outAmount), minimum: displayOutput(quote.minimumOut), blocks,
    outputRaw: quote.outAmount, minimumRaw: quote.minimumOut, worstPrice: cashPerToken(cash, quantity, units).toString(),
    impact: impact.toString(), slippageBps, fetchedAt: quote.fetchedAt,
    expiresAt: Math.min(quote.requestedAt + QUOTE_TTL, quote.expiresAt ?? Infinity),
    route: [...new Set(quote.route.map(hop => hop.venue))], units,
  };
  db.saveQuote(account, preview, blockLimit);
  return preview;
}

export async function executePaper(account: string, id: string) {
  const db = store();
  const previous = db.order(account, id);
  if (previous) return previous;
  const preview = db.preview(account, id);
  if (!preview || Date.now() >= preview.quote.expiresAt) {
    throw new ProviderError("stale_quote", "Get a fresh quote to place this paper order.", 409);
  }
  const units = await mintUnits(MARKETS[preview.quote.market]);
  if (units.multiplier !== preview.quote.units.multiplier || units.decimals !== preview.quote.units.decimals) {
    throw new ProviderError("stale_quote", "Mint units changed. Get a fresh quote.", 409);
  }
  if (preview.blockLimit > 0 && await currentBlockHeight() > preview.blockLimit) {
    throw new ProviderError("stale_quote", "The route passed its last valid block. Get a fresh quote.", 409);
  }
  return db.execute(account, id, Date.now());
}

export async function paperPortfolio(account: string, offset = 0): Promise<Portfolio> {
  const snapshot = store().account(account, offset);
  const positions = await Promise.all(snapshot.positions.map(async position => {
    try {
      const market = MARKETS[position.market];
      const units = await portfolioUnits(position.market, () => mintUnits(market));
      return {
        ...position, quantity: displayAmount(position.raw, units).toString(),
        averageCost: cashPerToken(position.cost, position.raw, units).toString(),
      };
    } catch {
      return { ...position, quantity: null, averageCost: null };
    }
  }));
  return { ...snapshot, positions };
}

const marked = shortCache<{ cash: string; time: number }>(18_000, 100);
export async function paperValuation(account: string): Promise<Valuation[]> {
  const positions = store().holdings(account);
  return Promise.all(positions.map(async position => {
    try {
      const result = await marked(`${position.market}:${position.raw}`, async () => {
        const { quote } = await getSpotQuote(MARKETS[position.market], "sell", BigInt(position.raw));
        return { cash: quote.minimumOut, time: quote.fetchedAt };
      });
      return { market: position.market, raw: position.raw, cash: result.cash, issue: null, fetchedAt: result.time };
    } catch (error) {
      return { market: position.market, raw: position.raw, cash: null, issue: providerIssue(error).message, fetchedAt: null };
    }
  }));
}
