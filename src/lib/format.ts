import { formatUnits, parseUnits } from "viem";

export const PRICE_DECIMALS = 18;
export const E18 = 10n ** 18n;

/** Number with thousands separators and at most `maxFrac` fraction digits. */
export function fmtNum(n: number, maxFrac = 4, minFrac = 0): string {
  if (!Number.isFinite(n)) return "-";
  return n.toLocaleString("en-US", { maximumFractionDigits: maxFrac, minimumFractionDigits: minFrac });
}

export function toNum(v: bigint | undefined, decimals: number): number {
  return v === undefined ? NaN : Number(formatUnits(v, decimals));
}

/** Token amount from raw units. */
export function fmtAmount(v: bigint | undefined, decimals: number, maxFrac = 4): string {
  if (v === undefined) return "-";
  return fmtNum(toNum(v, decimals), maxFrac);
}

/** Fraction digits that suit a price of this size. */
export function priceDigits(p: number): number {
  if (!p || !Number.isFinite(p)) return 2;
  if (p >= 1000) return 2;
  if (p >= 1) return 4;
  return Math.min(8, 2 + Math.ceil(-Math.log10(p)) + 2);
}

/** Order book price (quote per whole base, 1e18-scaled). */
export function fmtPrice(p: bigint | undefined, digits?: number): string {
  if (p === undefined || p === 0n) return "-";
  const n = toNum(p, PRICE_DECIMALS);
  const d = digits ?? priceDigits(n);
  return fmtNum(n, d, d);
}

export function parsePrice(s: string): bigint | undefined {
  return safeParse(s, PRICE_DECIMALS);
}

export function safeParse(s: string, decimals: number): bigint | undefined {
  const t = s.trim().replace(/,/g, "");
  if (!t || !/^\d*\.?\d*$/.test(t) || t === ".") return undefined;
  try {
    // Drop digits beyond the token's precision rather than failing.
    const [i, f = ""] = t.split(".");
    return parseUnits(f ? `${i || "0"}.${f.slice(0, decimals)}` : i, decimals);
  } catch {
    return undefined;
  }
}

/** Quote raw units for `base` raw units at `price`, matching MatchMaker.quoteFor. */
export function quoteFor(base: bigint, price: bigint, baseDec: number, quoteDec: number, roundUp = false): bigint {
  const num = base * price * 10n ** BigInt(quoteDec);
  const den = E18 * 10n ** BigInt(baseDec);
  return roundUp ? (num + den - 1n) / den : num / den;
}

/** Base raw units for `quote` raw units at `price`, matching MatchMaker.baseFor. */
export function baseFor(quote: bigint, price: bigint, baseDec: number, quoteDec: number): bigint {
  if (price === 0n) return 0n;
  return (quote * E18 * 10n ** BigInt(baseDec)) / (price * 10n ** BigInt(quoteDec));
}

/** Fee rate (parts per 100,000) as a percent string. */
export function fmtFee(rate: bigint | number): string {
  return `${fmtNum(Number(rate) / 1000, 3)}%`;
}

export function shortAddr(a?: string): string {
  return a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "";
}

export function fmtTime(ts: number): string {
  return new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function fmtDate(ts: number): string {
  return new Date(ts * 1000).toLocaleString([], { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const abs = (v: bigint) => (v < 0n ? -v : v);
