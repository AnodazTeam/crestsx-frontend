import { stringToHex } from "viem";

const KEY = "dex.ref";

/** Remember ?ref=CODE from the landing URL, so the first deposit can bind the referrer. */
export function captureRefFromUrl() {
  const code = new URLSearchParams(window.location.search).get("ref");
  if (code && isValidCode(code)) localStorage.setItem(KEY, code);
}

export function pendingRef(): string | undefined {
  return localStorage.getItem(KEY) ?? undefined;
}

export function clearPendingRef() {
  localStorage.removeItem(KEY);
}

/** Codes are bytes32: up to 32 bytes of text. */
export function isValidCode(code: string) {
  return code.length > 0 && new TextEncoder().encode(code).length <= 32;
}

export function codeToBytes32(code: string): `0x${string}` {
  return stringToHex(code, { size: 32 });
}

export function referralLink(code: string) {
  const u = new URL(window.location.href);
  u.search = `?ref=${encodeURIComponent(code)}`;
  u.hash = "";
  return u.toString();
}
