import "server-only";
import { z } from "zod";

export type ProviderCode =
  | "missing_config" | "provider_auth" | "provider_access" | "rate_limited" | "provider_unavailable"
  | "invalid_provider_data" | "invalid_market" | "coverage_incomplete" | "unit_basis_unknown"
  | "no_route" | "stale_quote" | "stale_window" | "insufficient_balance" | "order_blocked"
  | "quote_missing" | "portfolio_unavailable";

export class ProviderError extends Error {
  constructor(public code: ProviderCode, message: string, public status = 502) {
    super(message);
  }
}

export function providerIssue(error: unknown) {
  return error instanceof ProviderError ? { code: error.code, message: error.message }
    : { code: "provider_unavailable" as const, message: "The provider could not complete the request." };
}

export const envKey = (name: "COINGECKO_API_KEY" | "JUPITER_API_KEY") => process.env[name]?.trim();

export function requireKey(name: Parameters<typeof envKey>[0]) {
  const key = envKey(name);
  if (!key) throw new ProviderError("missing_config", `${name} must be configured on the server.`, 503);
  return key;
}

export const decimalValue = z.union([z.number(), z.string().max(80).regex(/^-?\d+(?:\.\d+)?(?:e[+-]?\d{1,3})?$/i)]);
export const rawAmount = z.string().regex(/^\d{1,20}$/).refine(value => BigInt(value) < 2n ** 64n);

export async function readJson(provider: string, url: URL | string, init: RequestInit = {}, timeout = 4500) {
  try {
    const signal = init.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout);
    const response = await fetch(url, { ...init, cache: "no-store", signal, redirect: "error" });
    if (response.status === 429) throw new ProviderError("rate_limited", `${provider} is rate limiting requests.`, 429);
    if (response.status === 401 || response.status === 403) {
      const body = await response.json().catch(() => null);
      const errorCode = body?.status?.error_code ?? body?.error_code;
      if (response.status === 401 || [10002, 10010, 10011].includes(errorCode)) {
        throw new ProviderError("provider_auth", `${provider} rejected the API credential.`, 502);
      }
      throw new ProviderError("provider_access", `${provider} denied access to this endpoint.`, 502);
    }
    if (provider === "Jupiter" && [400, 404, 422].includes(response.status)) {
      const body = await response.json().catch(() => null);
      if (typeof body?.error === "string" && /no (routes?|liquidity)|not tradable/i.test(body.error)) {
        throw new ProviderError("no_route", "Jupiter found no route for this size.");
      }
      throw new ProviderError("invalid_provider_data", "Jupiter rejected the quote request.");
    }
    if (!response.ok) throw new ProviderError("provider_unavailable", `${provider} could not complete the request.`);
    return await response.json() as unknown;
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    throw new ProviderError("provider_unavailable", `${provider} could not return data within the request deadline.`);
  }
}

export function shortCache<T>(ttl: number, capacity = 64, accept: (value: T) => boolean = () => true) {
  const entries = new Map<string, { until: number; data: Promise<T> }>();
  return (key: string, load: () => Promise<T>) => {
    const entry = entries.get(key);
    if (entry && entry.until > Date.now()) return entry.data;
    if (entries.size >= capacity) entries.delete(entries.keys().next().value!);
    const data = load();
    const pending = { until: Date.now() + ttl, data };
    entries.set(key, pending);
    const clear = () => { if (entries.get(key) === pending) entries.delete(key); };
    void data.then(value => { if (!accept(value)) clear(); }, clear);
    return data;
  };
}
