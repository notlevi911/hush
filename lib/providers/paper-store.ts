import "server-only";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cashPerToken } from "@/lib/hush/order";
import type { MarketId } from "@/lib/hush/market";
import type { PaperOrder, PaperQuote, Side } from "@/lib/hush/workspace";
import { ProviderError } from "./http";

const STARTING = 100_000_000_000n;
const PAGE_SIZE = 50;
type CashRow = { cash: string; realized: string };
export type Holding = { market: MarketId; raw: string; cost: string };

export class PaperStore {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        cash TEXT NOT NULL,
        realized TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS positions (
        account TEXT NOT NULL,
        market TEXT NOT NULL,
        raw TEXT NOT NULL,
        cost TEXT NOT NULL,
        PRIMARY KEY (account, market)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS previews (
        account TEXT NOT NULL,
        id TEXT NOT NULL,
        expiry INTEGER NOT NULL,
        block_limit INTEGER NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (account, id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS preview_expiry ON previews(expiry);
      CREATE TABLE IF NOT EXISTS orders (
        account TEXT NOT NULL,
        id TEXT NOT NULL,
        filled INTEGER NOT NULL,
        payload TEXT NOT NULL,
        PRIMARY KEY (account, id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS order_history ON orders(account, filled DESC);
    `);
  }

  balance(account: string) {
    this.db.prepare("INSERT OR IGNORE INTO accounts (id, cash, realized) VALUES (?, ?, '0')").run(account, STARTING.toString());
    return this.db.prepare("SELECT cash, realized FROM accounts WHERE id = ?").get(account) as CashRow;
  }

  holdings(account: string) {
    return this.db.prepare("SELECT market, raw, cost FROM positions WHERE account = ? ORDER BY market").all(account) as Holding[];
  }

  history(account: string, offset = 0, filters: { market?: MarketId; side?: Side } = {}) {
    const market = filters.market ?? null;
    const side = filters.side ?? null;
    const rows = this.db.prepare(`
      SELECT payload FROM orders WHERE account = ?
      AND (? IS NULL OR json_extract(payload, '$.market') = ?)
      AND (? IS NULL OR json_extract(payload, '$.side') = ?)
      ORDER BY filled DESC, id DESC LIMIT ? OFFSET ?
    `).all(account, market, market, side, side, PAGE_SIZE + 1, offset) as { payload: string }[];
    return { orders: rows.slice(0, PAGE_SIZE).map(row => JSON.parse(row.payload) as PaperOrder), hasMoreOrders: rows.length > PAGE_SIZE };
  }

  account(account: string, offset = 0) {
    this.balance(account);
    this.db.exec("BEGIN");
    try {
      const balance = this.db.prepare("SELECT cash, realized FROM accounts WHERE id = ?").get(account) as CashRow;
      const snapshot = { ...balance, startingCash: STARTING.toString(), positions: this.holdings(account), ...this.history(account, offset) };
      this.db.exec("COMMIT");
      return snapshot;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  saveQuote(account: string, quote: PaperQuote, blockLimit: number) {
    this.db.prepare("DELETE FROM previews WHERE expiry < ?").run(Date.now() - 60_000);
    this.db.prepare("INSERT INTO previews (account, id, expiry, block_limit, payload) VALUES (?, ?, ?, ?, ?)")
      .run(account, quote.id, quote.expiresAt, blockLimit, JSON.stringify(quote));
  }

  preview(account: string, id: string) {
    const row = this.db.prepare("SELECT payload, block_limit FROM previews WHERE account = ? AND id = ?")
      .get(account, id) as { payload: string; block_limit: number } | undefined;
    return row && { quote: JSON.parse(row.payload) as PaperQuote, blockLimit: row.block_limit };
  }

  order(account: string, id: string) {
    const row = this.db.prepare("SELECT payload FROM orders WHERE account = ? AND id = ?")
      .get(account, id) as { payload: string } | undefined;
    return row ? JSON.parse(row.payload) as PaperOrder : null;
  }

  execute(account: string, id: string, now: number): PaperOrder {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const duplicate = this.order(account, id);
      if (duplicate) {
        this.db.exec("COMMIT");
        return duplicate;
      }
      const preview = this.preview(account, id);
      if (!preview || now >= preview.quote.expiresAt) {
        throw new ProviderError("stale_quote", "Get a fresh quote to place this paper order.", 409);
      }
      const { quote } = preview;
      if (quote.blocks.length) throw new ProviderError("order_blocked", quote.blocks[0], 409);

      const balances = this.balance(account);
      const position = this.db.prepare("SELECT raw, cost FROM positions WHERE account = ? AND market = ?")
        .get(account, quote.market) as Pick<Holding, "raw" | "cost"> | undefined;
      const buying = quote.side === "buy";
      const cash = BigInt(balances.cash);
      const quantityHeld = BigInt(position?.raw ?? "0");
      const costBasis = BigInt(position?.cost ?? "0");
      const quantity = BigInt(buying ? quote.minimumRaw : quote.inputRaw);
      const cashTraded = BigInt(buying ? quote.inputRaw : quote.minimumRaw);
      if (buying ? cashTraded > cash : quantity > quantityHeld) {
        throw new ProviderError("insufficient_balance", "Your paper balance changed. Review the order size and get a new quote.", 409);
      }
      const removedCost = buying ? 0n : costBasis * quantity / quantityHeld;
      const realized = buying ? null : cashTraded - removedCost;
      const nextCash = buying ? cash - cashTraded : cash + cashTraded;
      const nextQty = buying ? quantityHeld + quantity : quantityHeld - quantity;
      const nextCost = buying ? costBasis + cashTraded : costBasis - removedCost;
      const order: PaperOrder = {
        id, market: quote.market, side: quote.side, cash: cashTraded.toString(), quantityRaw: quantity.toString(),
        quantity: buying ? quote.minimum : quote.input, price: cashPerToken(cashTraded, quantity, quote.units).toString(),
        realized: realized?.toString() ?? null, time: now, route: quote.route,
      };
      this.db.prepare("UPDATE accounts SET cash = ?, realized = ? WHERE id = ?")
        .run(nextCash.toString(), (BigInt(balances.realized) + (realized ?? 0n)).toString(), account);
      if (nextQty === 0n) {
        this.db.prepare("DELETE FROM positions WHERE account = ? AND market = ?").run(account, quote.market);
      } else {
        this.db.prepare(`
          INSERT INTO positions (account, market, raw, cost) VALUES (?, ?, ?, ?)
          ON CONFLICT (account, market) DO UPDATE SET raw = excluded.raw, cost = excluded.cost
        `).run(account, quote.market, nextQty.toString(), nextCost.toString());
      }
      this.db.prepare("INSERT INTO orders (account, id, filled, payload) VALUES (?, ?, ?, ?)")
        .run(account, id, now, JSON.stringify(order));
      this.db.prepare("DELETE FROM previews WHERE account = ? AND id = ?").run(account, id);
      this.db.exec("COMMIT");
      return order;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
}

const state = globalThis as typeof globalThis & { hushStore?: PaperStore };

export function store() {
  if (!state.hushStore) {
    const path = resolve(/* turbopackIgnore: true */ process.env.PAPER_DB_PATH?.trim() || ".hush/paper.sqlite");
    try {
      mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
      state.hushStore = new PaperStore(new DatabaseSync(path));
    } catch {
      throw new ProviderError("portfolio_unavailable", "Paper account storage is unavailable on this server.", 503);
    }
  }
  return state.hushStore;
}
