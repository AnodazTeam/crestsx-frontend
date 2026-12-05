import { useState } from "react";
import { useReadContract } from "wagmi";
import { poolAbi, referralAbi } from "../abi";
import { usePoolBalances, useWalletBalances } from "../hooks/useBalances";
import type { Token } from "../hooks/useMarkets";
import { useDex } from "../lib/dex";
import { fmtAmount, safeParse } from "../lib/format";
import { clearPendingRef, codeToBytes32, pendingRef } from "../lib/referral";
import { useTx } from "../lib/tx";
import { AmountInput } from "./AmountInput";
import { Modal } from "./Modal";

/** Deposit into or withdraw from a token's pool. Withdraw pays pending depositor rewards first. */
export function DepositModal({ token, mode: initial, onClose }: { token: Token; mode: "deposit" | "withdraw"; onClose: () => void }) {
  const [mode, setMode] = useState(initial);
  const [value, setValue] = useState("");
  const { dep, account, chainId } = useDex();
  const { send, ensureAllowance } = useTx();
  const wallet = useWalletBalances([token.address]).get(token.address.toLowerCase());
  const pool = usePoolBalances([token.address]).get(token.address.toLowerCase());
  const { data: referrer } = useReadContract({
    address: dep?.referral,
    abi: referralAbi,
    functionName: "referrerOf",
    args: account ? [account] : undefined,
    chainId,
    query: { enabled: !!dep?.referral && !!account },
  });
  const ref = pendingRef();
  const useCode = mode === "deposit" && !!ref && referrer === "0x0000000000000000000000000000000000000000";
  const amount = safeParse(value, token.decimals);
  const max = mode === "deposit" ? wallet : pool?.available;
  const tooMuch = amount !== undefined && max !== undefined && amount > max;
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!amount) return;
    setBusy(true);
    try {
      if (mode === "deposit") {
        if (!(await ensureAllowance(token.address, token.pool, amount, token.symbol))) return;
        const ok = useCode
          ? await send(`Deposit ${value} ${token.symbol}`, { address: token.pool, abi: poolAbi, functionName: "depositWithCode", args: [amount, codeToBytes32(ref!)] })
          : await send(`Deposit ${value} ${token.symbol}`, { address: token.pool, abi: poolAbi, functionName: "deposit", args: [amount] });
        if (ok && useCode) clearPendingRef();
        if (ok) onClose();
      } else {
        if (await send(`Withdraw ${value} ${token.symbol}`, { address: token.pool, abi: poolAbi, functionName: "withdraw", args: [amount] })) onClose();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={`${token.symbol} pool`} onClose={onClose}>
      <div className="tabs small">
        <button className={mode === "deposit" ? "active" : ""} onClick={() => setMode("deposit")}>
          Deposit
        </button>
        <button className={mode === "withdraw" ? "active" : ""} onClick={() => setMode("withdraw")}>
          Withdraw
        </button>
      </div>
      <div className="kv">
        <span>Wallet</span>
        <span>{fmtAmount(wallet, token.decimals, 6)} {token.symbol}</span>
        <span>Pool available</span>
        <span>{fmtAmount(pool?.available, token.decimals, 6)}</span>
        <span>In open orders</span>
        <span>{fmtAmount(pool?.locked, token.decimals, 6)}</span>
        <span>Pending reward</span>
        <span>{fmtAmount(pool?.pendingReward, token.decimals, 6)}</span>
      </div>
      <AmountInput value={value} onChange={setValue} suffix={token.symbol} max={max} decimals={token.decimals} />
      {useCode && <p className="note">Referral code "{ref}" will be applied with this deposit.</p>}
      {mode === "withdraw" && pool?.pendingReward ? <p className="note">Your pending reward is paid out with the withdrawal.</p> : null}
      <button className="primary wide" disabled={!account || !amount || tooMuch || busy} onClick={submit}>
        {!account ? "Connect wallet" : tooMuch ? "Amount too high" : mode === "deposit" ? "Deposit" : "Withdraw"}
      </button>
      <p className="note muted">
        Tokens in the pool can be traded on every market that uses {token.symbol}. Funds in open orders are locked until the order
        fills or is cancelled.
      </p>
    </Modal>
  );
}
