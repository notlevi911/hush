import Decimal from "decimal.js";

export const Exact = Decimal.clone({ precision: 64 });
export const USDC_SCALE = 1_000_000;
export const toBase = (amount: string) => BigInt(new Exact(amount).times(USDC_SCALE).floor().toFixed(0));
export const fromBase = (amount: string | bigint) => new Exact(amount.toString()).div(USDC_SCALE);

export function minimum(...values: bigint[]) {
  return values.reduce((lowest, value) => value < lowest ? value : lowest);
}
