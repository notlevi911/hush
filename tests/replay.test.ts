import { describe, expect, it } from "vitest";
import { fixtureReplay, FIXTURE_START } from "@/fixtures/replay";
import { fromBase, toBase } from "@/lib/hush/amount";
import { runReplay, type ReplayData } from "@/lib/hush/replay";
import { DEFAULT_TICKET, replaySchema, ticketSchema } from "@/lib/hush/ticket";

const ticket = { ...DEFAULT_TICKET, budget: "1800", maxSlice: "500", windows: 6 };
const base = (value: string) => toBase(value).toString();

describe("paper replay", () => {
  it("matches the six-window regression exactly", () => {
    const result = runReplay(ticket, fixtureReplay(6));
    expect(result.ceiling).toBe("129.28");
    expect(result.rows.map(row => row.adaptive.amount)).toEqual(["400", "90", "0", "180", "0", "500"].map(base));
    expect(result.rows.map(row => row.fixed.amount)).toEqual(["300", "300", "300", "300", "0", "300"].map(base));
    expect(result.adaptive).toEqual({ allocated: base("1170"), unallocated: base("630"), peak: "0.1", aboveCap: 0, emptyProposals: 0 });
    expect(result.fixed).toMatchObject({ allocated: base("1500"), unallocated: base("300"), aboveCap: 2, emptyProposals: 1 });
    expect(Number(result.fixed.peak)).toBeCloseTo(1 / 3);
    expect(result.rows[2].fixed.guarded).toBeNull();
    expect(result.rows[3]).toMatchObject({ usable: "1800", topWalletShare: "0.7" });
    expect(result.rows[4].priceCheck).toBe("above_ceiling");
  });

  it("floors positive sizing and puts all fixed rounding remainder in the final window", () => {
    const data: ReplayData = fixtureReplay(6);
    data.candles = data.candles.map(candle => ({ ...candle, close: "128", volume: "123.12345678" }));
    data.trades.push({ time: FIXTURE_START + 601, id: "one", wallet: "a", usd: "1" },
      { time: FIXTURE_START + 602, id: "two", wallet: "b", usd: "1" });
    const result = runReplay({ ...ticket, budget: "60.000005", maxSlice: "15", ceiling: "128" }, data);
    expect(result.rows.map(row => row.fixed.amount)).toEqual([...Array(5).fill(base("10")), base("10.000005")]);
    expect(result.fixed.unallocated).toBe("0");
    expect(result.rows[0].adaptive.amount).toBe(base("12.312345"));
    expect(fromBase(result.adaptive.allocated).plus(fromBase(result.adaptive.unallocated)).toString()).toBe("60.000005");
    expect(result.rows[0].priceCheck).toBe("pass");
  });

  it("distinguishes zero volume, missing candles, unavailable price and uncovered volume", () => {
    const data = fixtureReplay(6);
    data.candles = data.candles.filter(candle => candle.time !== FIXTURE_START + 300);
    data.candles[3].close = null;
    data.coverage.set(FIXTURE_START, { complete: false, reason: "A page failed." });
    const result = runReplay(ticket, data);
    expect(result.unassessed).toBe(1);
    expect(result.rows[0]).toMatchObject({ usable: null, coverage: "unknown", coverageReason: "A page failed.",
      adaptive: { amount: "0", raw: "0", guarded: null, reason: "coverage_incomplete" },
      fixed: { amount: base("300"), raw: "0.075", guarded: null } });
    expect(result.rows[1]).toMatchObject({ coverage: "gap", adaptive: { reason: "data_gap" }, fixed: { amount: "0" } });
    expect(result.rows[2]).toMatchObject({ coverage: "empty", fixed: { amount: base("300"), raw: null, guarded: null } });
    expect(result.rows[4].priceCheck).toBe("price_unavailable");
  });

  it("deduplicates by trade identity within the half-open interval and guards strictly above 50%", () => {
    const start = FIXTURE_START;
    const end = start + 300;
    const trades = [
      { time: start, id: "included", wallet: "a", usd: "50", signature: "same-signature" },
      { time: start + 30, id: "different", wallet: "A", usd: "50", signature: "same-signature" },
      { time: start - 1, id: "before", wallet: "a", usd: "1000" },
      { time: end, id: "after", wallet: "a", usd: "1000" },
    ];
    const result = runReplay(ticket, {
      start, end, candles: [{ time: start, open: "100", close: "100", volume: "100" }],
      coverage: new Map([[start, { complete: true }]]), trades: [...trades, trades[0]],
    });
    expect(result.rows[0]).toMatchObject({ topWalletShare: "0.5", usable: "100", tradeCount: 2, distinctWallets: 2, decisionAt: end });
  });

  it("requires a first open or an explicit ceiling and never rolls a blocked fixed slice", () => {
    const data = fixtureReplay(6);
    data.candles[0].open = null;
    const missing = runReplay(ticket, data);
    const explicit = runReplay({ ...ticket, ceiling: "129.28" }, data);
    expect(missing.needsCeiling).toBe(true);
    expect(missing.fixed.allocated).toBe("0");
    expect(explicit.rows[5].fixed.amount).toBe(base("300"));
    expect(explicit.fixed.unallocated).toBe(base("300"));
  });
});

describe("ticket input", () => {
  it.each(["nonsense", "1e6", "1234567890123", "0.0000001", "", "100000.000001"])("rejects an invalid budget %s without throwing", budget => {
    expect(ticketSchema.safeParse({ ...DEFAULT_TICKET, budget }).success).toBe(false);
  });

  it("rejects future, misaligned, malformed and out-of-bounds live ranges", () => {
    const live = { ...DEFAULT_TICKET, mode: "live" };
    const end = Math.floor(Date.now() / 300_000) * 300;
    const start = end - 144 * 300;
    expect(replaySchema.safeParse({ ticket: live, range: { start, end } }).success).toBe(true);
    expect(replaySchema.safeParse({ ticket: live, range: { start: start + 1, end } }).success).toBe(false);
    expect(replaySchema.safeParse({ ticket: live, range: { start: start + 300, end: end + 300 } }).success).toBe(false);
    expect(ticketSchema.safeParse({ ...live, maxSlice: "80000" }).success).toBe(false);
    expect(ticketSchema.safeParse({ ...live, market: "random" }).success).toBe(false);
    expect(ticketSchema.safeParse({ ...live, windows: 145 }).success).toBe(false);
  });
});
