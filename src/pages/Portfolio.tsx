import { useState } from "react";
import { parseUnits } from "viem";
import { useReadContract } from "wagmi";
import { factoryAbi, mockErc20Abi, poolAbi } from "../abi";
import { DepositModal } from "../components/DepositModal";
import { usePoolBalances, useWalletBalances } from "../hooks/useBalances";
import { useMarkets, type Token } from "../hooks/useMarkets";
import { useDex } from "../lib/dex";
import { fmtAmount, fmtNum } from "../lib/format";
import { useTx } from "../lib/tx";

export function Portfolio() {
  const { dep, account, chainId } = useDex();
  const { tokens } = useMarkets();
  const list = [...tokens.values()].sort((a, b) => Number(a.symbol.startsWith("DW-")) - Number(b.symbol.startsWith("DW-")) || a.symbol.localeCompare(b.symbol));
  const addrs = list.map((t) => t.address);
  const pool = usePoolBalances(addrs);
  const wallet = useWalletBalances(addrs);
  const { send } = useTx();
  const [modal, setModal] = useState<{ token: Token; mode: "deposit" | "withdraw" }>();
  const { data: shareRate } = useReadContract({ address: dep?.factory, abi: factoryAbi, functionName: "depositorShareRate", chainId });

  return (
    <div className="page">
      <h2>Pools</h2>
      <p className="muted">
        Deposit once into a token's pool and trade on every market that uses it. Depositors earn
        {shareRate !== undefined ? ` ${fmtNum(Number(shareRate) / 100, 2)}% of` : " a share of"} the protocol's trading fees in each
        pool, pro rata to their balance (available plus in orders). Claim rewards any time; a withdrawal pays them out first.
      </p>
      {!account && <div className="empty">Connect a wallet to see your balances.</div>}
      <div className="panel">
        <table>
          <thead>
            <tr>
              <th>Token</th><th>Wallet</th><th>Pool available</th><th>In orders</th><th>Pending reward</th><th />
            </tr>
          </thead>
          <tbody>
            {list.map((t) => {
              const b = pool.get(t.address.toLowerCase());
              const w = wallet.get(t.address.toLowerCase());
              return (
                <tr key={t.address}>
                  <td>
                    <strong>{t.symbol}</strong>
                    <div className="mono muted small">{t.address}</div>
                  </td>
                  <td>{fmtAmount(w, t.decimals, 6)}</td>
                  <td>{fmtAmount(b?.available, t.decimals, 6)}</td>
                  <td>{fmtAmount(b?.locked, t.decimals, 6)}</td>
                  <td className={b?.pendingReward ? "up" : ""}>{fmtAmount(b?.pendingReward, t.decimals, 6)}</td>
                  <td className="actions">
                    <button disabled={!account} onClick={() => setModal({ token: t, mode: "deposit" })}>Deposit</button>
                    <button disabled={!account} onClick={() => setModal({ token: t, mode: "withdraw" })}>Withdraw</button>
                    <button
                      disabled={!account || !b?.pendingReward}
                      onClick={() => send(`Claim ${t.symbol} reward`, { address: t.pool, abi: poolAbi, functionName: "claimReward" })}
                    >
                      Claim
                    </button>
                    {dep?.faucet && dep.tokens?.some((x) => x.address.toLowerCase() === t.address.toLowerCase()) && (
                      <button
                        disabled={!account}
                        title="Local demo tokens only"
                        onClick={() => send(`Mint test ${t.symbol}`, { address: t.address, abi: mockErc20Abi, functionName: "mint", args: [account!, parseUnits("10000", t.decimals)] })}
                      >
                        Faucet
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {!list.length && <tr><td colSpan={6} className="empty">No tokens listed yet</td></tr>}
          </tbody>
        </table>
      </div>
      {modal && <DepositModal token={modal.token} mode={modal.mode} onClose={() => setModal(undefined)} />}
    </div>
  );
}
