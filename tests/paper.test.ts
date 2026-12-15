import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { PaperQuote } from "@/lib/hush/workspace";
import { quoteInput } from "@/lib/hush/order";
import { PaperStore } from "@/lib/providers/paper-store";

const account = "paper-account";
const time = 1_800_000_000_000;
let sqlite: DatabaseSync;
let db: PaperStore;

function preview(id: string, fields: Partial<PaperQuote> = {}): PaperQuote {
  return {
    id, market: "COINx", side: "buy", input: "100", inputRaw: "100000000",
    expected: "1.01", outputRaw: "101000000", minimum: "1", minimumRaw: "100000000",
    worstPrice: "100", impact: "0.3", slippageBps: 50, fetchedAt: time, expiresAt: time + 30_000,
    route: ["Raydium CLMM"], units: { decimals: 8, multiplier: "1", verified: true, note: "" }, blocks: [],
    ...fields,
  };
}

beforeEach(() => {
  sqlite = new DatabaseSync(":memory:");
  db = new PaperStore(sqlite);
});
afterEach(() => sqlite.close());

describe("paper ledger", () => {
  it("fills at minimum output and replays the same receipt idempotently without spending twice", () => {
    db.saveQuote(account, preview("buy"), 0);
    const first = db.execute(account, "buy", time + 1);
    expect(first).toMatchObject({ side: "buy", quantity: "1", cash: "100000000", price: "100" });
    expect(db.execute(account, "buy", time + 100_000)).toEqual(first);
    expect(db.account(account)).toMatchObject({
      cash: "99900000000", realized: "0", positions: [{ market: "COINx", raw: "100000000", cost: "100000000" }],
      orders: [first],
    });
  });

  it("applies proportional cost when selling and closes a fully sold position", () => {
    db.saveQuote(account, preview("buy"), 0);
    db.execute(account, "buy", time + 1);
    const sell = preview("sell1", {
      side: "sell", inputRaw: "30000000", input: "0.3", minimumRaw: "33000000", minimum: "33", outputRaw: "33100000",
    });
    db.saveQuote(account, sell, 0);
    expect(db.execute(account, "sell1", time + 2)).toMatchObject({ side: "sell", realized: "3000000", price: "110" });
    expect(db.holdings(account)).toEqual([{ market: "COINx", raw: "70000000", cost: "70000000" }]);
    db.saveQuote(account, { ...sell, id: "sell2", inputRaw: "70000000", input: "0.7", minimumRaw: "63000000", minimum: "63" }, 0);
    expect(db.execute(account, "sell2", time + 3).realized).toBe("-7000000");
    expect(db.account(account)).toMatchObject({ cash: "99996000000", realized: "-4000000", positions: [] });
  });

  it("filters order history by market and side within the account", () => {
    db.saveQuote(account, preview("one"), 0);
    db.saveQuote(account, preview("two", { market: "NVDAx" }), 0);
    db.execute(account, "one", time + 1);
    db.execute(account, "two", time + 2);
    expect(db.history(account, 0, { market: "NVDAx", side: "buy" }).orders.map(order => order.id)).toEqual(["two"]);
    expect(db.history(account, 0, { side: "sell" }).orders).toEqual([]);
    expect(db.history("other", 0, { market: "NVDAx" }).orders).toEqual([]);
  });

  it("rechecks funds and rolls back a second preview after the first spends the same balance", () => {
    const allCash = { inputRaw: "100000000000", input: "100000" };
    db.saveQuote(account, preview("one", allCash), 0);
    db.saveQuote(account, preview("two", allCash), 0);
    db.execute(account, "one", time + 1);
    expect(() => db.execute(account, "two", time + 2)).toThrow(/balance changed/);
    expect(db.account(account).orders).toHaveLength(1);
    expect(db.balance(account).cash).toBe("0");
  });

  it("isolates accounts and rejects expired or blocked instructions even when sent directly", () => {
    db.saveQuote(account, preview("valid"), 0);
    db.saveQuote(account, preview("blocked", { blocks: ["Impact too high."] }), 0);
    expect(() => db.execute("other", "valid", time + 1)).toThrow(/fresh quote/);
    expect(() => db.execute(account, "valid", time + 30_000)).toThrow(/fresh quote/);
    expect(() => db.execute(account, "blocked", time + 1)).toThrow(/Impact too high/);
    expect(db.account(account)).toMatchObject({ cash: "100000000000", positions: [], orders: [] });
  });
});

it("rejects malformed, negative and zero amounts at the API boundary", () => {
  const input = { market: "COINx", side: "buy", maxImpact: "0.5" };
  for (const amount of ["malformed", "", "-1", "0", "1e4", "1000001"]) {
    expect(quoteInput.safeParse({ ...input, amount }).success).toBe(false);
  }
});
