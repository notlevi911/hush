import { Exact, fromBase } from "@/lib/hush/amount";

export const number = (value: string | null, digits = 2) => {
  if (value === null) return "—";
  const [whole, fraction] = new Exact(value).toFixed(digits).split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ? `.${fraction.replace(/0+$/, "")}`.replace(/\.$/, "") : "");
};
export const usd = (value: string | null) => value === null ? "—" : `$${number(value)}`;
export const usdc = (base: string) => {
  const value = fromBase(base);
  return number(value.toString(), value.abs().lt("0.01") ? 6 : 2);
};
export const percent = (ratio: string | null, digits = 1) => ratio === null ? "—"
  : `${new Exact(ratio).times(100).toFixed(digits)}%`;
export const utc = (seconds: number) => new Date(seconds * 1000).toISOString().slice(11, 16);
export const utcDate = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10);
export const fullUtc = (seconds: number) => `${utcDate(seconds)} ${utc(seconds)} UTC`;
export const instantUtc = (ms: number) => `${new Date(ms).toISOString().slice(11, 19)} UTC`;
export const compact = (value: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value);

export const reasonText: Record<string, string> = {
  proposed: "Price cleared the ceiling",
  data_gap: "Candle missing",
  price_unavailable: "Price or ceiling unavailable",
  above_ceiling: "Close above ceiling",
  zero_volume: "Zero observed volume",
  coverage_incomplete: "Trade coverage incomplete",
  budget_used: "Budget fully allocated",
  below_base_unit: "Below one USDC base unit",
  stale_window: "The latest closed window needs a refresh",
  unit_basis_unknown: "Price unit basis unavailable",
};
