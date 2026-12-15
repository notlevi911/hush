import "server-only";
import { z } from "zod";
import { Exact } from "@/lib/hush/amount";
import { type Market, USDC_MINT } from "@/lib/hush/market";
import { decimalValue, ProviderError, readJson, shortCache } from "./http";

const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
const SPL_TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const mintAccount = z.object({
  owner: z.string(), executable: z.literal(false),
  data: z.object({ parsed: z.object({
    type: z.literal("mint"),
    info: z.object({ decimals: z.number().int().min(0).max(18), isInitialized: z.literal(true),
      extensions: z.array(z.object({ extension: z.string(), state: z.unknown() })).optional() }),
  }) }),
});
const accounts = z.object({ result: z.object({ value: z.tuple([mintAccount, mintAccount]) }) });
const scale = z.object({
  multiplier: decimalValue, newMultiplier: decimalValue, newMultiplierEffectiveTimestamp: z.number().int(),
});
export type MintUnits = { decimals: number; multiplier: string; verified: boolean; note: string };

export function parseMintUnits(payload: unknown, expectedDecimals: number | undefined, start: number, now: number): MintUnits {
  const result = accounts.safeParse(payload);
  if (!result.success) throw new ProviderError("unit_basis_unknown", "Solana RPC did not supply parsed mint accounts.");
  const [asset, usdc] = result.data.result.value;
  const info = asset.data.parsed.info;
  if (asset.owner !== TOKEN_2022 || usdc.owner !== SPL_TOKEN || usdc.data.parsed.info.decimals !== 6 ||
      (expectedDecimals !== undefined && info.decimals !== expectedDecimals) || info.extensions?.some(ext => ext.extension === "interestBearingConfig")) {
    throw new ProviderError("unit_basis_unknown", "Solana returned unsupported or mismatched mint units.");
  }
  const extension = scale.safeParse(info.extensions?.find(ext => ext.extension === "scaledUiAmountConfig")?.state);
  if (!extension.success) throw new ProviderError("unit_basis_unknown", "The xStock multiplier could not be read.");
  const current = new Exact(extension.data.multiplier);
  const pending = new Exact(extension.data.newMultiplier);
  if (current.lte(0) || pending.lte(0)) throw new ProviderError("unit_basis_unknown", "Invalid xStock mint multiplier.");
  const effectiveAt = extension.data.newMultiplierEffectiveTimestamp;
  const multiplier = (effectiveAt <= now ? pending : current).toString();
  const atWindow = (effectiveAt <= start ? pending : current).toString();
  const verified = multiplier === "1" && atWindow === "1" && (effectiveAt <= now || pending.eq(1));
  return {
    decimals: info.decimals, multiplier, verified,
    note: verified ? "Solana RPC confirms that raw decimal units and scaled display units coincide."
      : "Solana display units are available. CoinGecko’s candle basis could not be established for this multiplier.",
  };
}

const cache = shortCache<unknown>(12_000, 2);
function rpcUrl() {
  try {
    const url = new URL(process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com");
    if (url.protocol === "https:") return url;
  } catch { /* Keep malformed server settings out of the response. */ }
  throw new ProviderError("missing_config", "SOLANA_RPC_URL must be a valid HTTPS server URL.", 503);
}

export async function loadMintUnits(market: Market, expectedDecimals: number | undefined, start: number) {
  const payload = await cache(market.mint, () => readJson("Solana RPC", rpcUrl(), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts",
      params: [[market.mint, USDC_MINT], { encoding: "jsonParsed", commitment: "confirmed" }] }),
  }));
  return parseMintUnits(payload, expectedDecimals, start, Math.floor(Date.now() / 1000));
}

const heights = shortCache<number>(1000, 1);
export function currentBlockHeight() {
  return heights("height", async () => {
    const payload = await readJson("Solana RPC", rpcUrl(), {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBlockHeight", params: [{ commitment: "confirmed" }] }),
    }, 2000);
    const height = z.object({ result: z.number().int().nonnegative() }).safeParse(payload);
    if (!height.success) throw new ProviderError("stale_quote", "The quote block expiry could not be verified.");
    return height.data.result;
  });
}
