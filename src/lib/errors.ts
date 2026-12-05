import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, type Abi, type AbiItem } from "viem";
import * as abis from "../abi";

/** Every custom error of every contract, so a revert bubbling up from a Pool decodes in a market call. */
export const allErrors: Abi = (() => {
  const seen = new Set<string>();
  const out: AbiItem[] = [];
  for (const abi of Object.values(abis)) {
    for (const item of abi as readonly AbiItem[]) {
      if (item.type !== "error") continue;
      const key = `${item.name}(${item.inputs.map((i) => i.type).join(",")})`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(item);
      }
    }
  }
  return out as Abi;
})();

const friendly: Record<string, string> = {
  InsufficientBalance: "Not enough available balance in the pool. Deposit first.",
  InsufficientAvailable: "Not enough available balance in the pool.",
  InsufficientMargin: "Not enough free margin for this order.",
  OrderTooSmall: "Order is below the market's minimum size.",
  Slippage: "Price moved beyond your slippage limit.",
  Paused: "Trading is paused.",
  OutsidePriceBand: "Limit price must be within 10% of the mark price.",
  WouldTake: "Post-only order would trade immediately.",
  NotOrderOwner: "That order is not yours.",
  OrderNotFound: "Order is no longer open.",
  AlreadyReferred: "You already have a referrer.",
  SelfReferral: "You cannot use your own code.",
  UnknownCode: "Unknown referral code.",
  CodeTaken: "That code is taken.",
  InvalidCode: "Invalid code.",
  Expired: "The series has expired.",
  NotExpired: "The series has not expired yet.",
  NotSettled: "The series is not settled yet.",
  AlreadySettled: "Already settled.",
  NothingWritten: "You did not write any warrants in this series.",
  TooManyMarkets: "Too many open futures markets on this account (max 16).",
  MarketInactive: "This futures market is inactive.",
  WalkTooLong: "Book too deep to place without a hint. Try again.",
  ObservationUnavailable: "Not enough price history for the oracle yet.",
};

export function errorMessage(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return "Rejected in wallet.";
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = revert?.data?.errorName;
    if (name) return friendly[name] ?? name;
    if (revert?.reason) return revert.reason;
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}
