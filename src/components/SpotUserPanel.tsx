import { useState } from "react";
import { useReadContracts } from "wagmi";
import { matchMakerAbi, orderBookLensAbi } from "../abi";
import type { PoolBalance } from "../hooks/useBalances";
import type { Market } from "../hooks/useMarkets";
import { live, useDex } from "../lib/dex";
import type { Fill } from "../lib/fills";
import { fmtAmount, fmtDate, fmtPrice, quoteFor, toNum, fmtNum } from "../lib/format";
import { useTx } from "../lib/tx";

type Order = { id: bigint; owner: string; isBuy: boolean; timestamp: bigint; price: bigint; amount: bigint; locked: bigint };

export function SpotUserPanel({ market: m, fills, baseBal, quoteBal, onDeposit }: {
  market: Market; fills?: Fill[]; baseBal?: PoolBalance; quoteBal?: PoolBalance; onDeposit: (t: "base" | "quote", mode: "deposit" | "withdraw") => void;
}) {
  const [tab, setTab] = useState<"open" | "history" | "balances">("open");
  const { dep, account, chainId } = useDex();
  const { send } = useTx();
  const q = useReadContracts({
    contracts: [true, false].map((isBuy) => ({
      address: dep?.orderBookLens, abi: orderBookLensAbi, functionName: "getOrdersOf", args: [m.matchMaker, account!, isBuy, 0n, 500n], chainId,
    })),
    query: { enabled: !!account && !!dep, ...live },
  });
  const orders: Order[] = (q.data ?? []).flatMap((r) => (r.status === "success" ? ((r.result as unknown as [Order[], bigint])[0] as Order[]) : []));
  orders.sort((a, b) => Number(b.timestamp - a.timestamp));
  const me = account?.toLowerCase();
  const mine = (fills ?? []).filter((f) => f.maker.toLowerCase() === me || f.taker.toLowerCase() === me).slice(-100).reverse();

  return (
    <div className="panel user-panel">
      <div className="tabs">
        <button className={tab === "open" ? "active" : ""} onClick={() => setTab("open")}>
          Open orders ({orders.length})
        </button>
        <button className={tab === "history" ? "active" : ""} onClick={() => setTab("history")}>
          Trade history
        </button>
        <button className={tab === "balances" ? "active" : ""} onClick={() => setTab("balances")}>
          Balances
        </button>
        {tab === "open" && orders.length > 1 && (
          <button
            className="link right"
            onClick={() => send("Cancel all orders", { address: m.matchMaker, abi: matchMakerAbi, functionName: "cancelOrders", args: [orders.map((o) => o.id)] })}
          >
            Cancel all
          </button>
        )}
      </div>
      {!account ? (
        <div className="empty">Connect a wallet to see your orders.</div>
      ) : tab === "open" ? (
        <table>
          <thead>
            <tr><th>Time</th><th>Side</th><th>Price</th><th>Open ({m.baseSymbol})</th><th>Value ({m.quoteSymbol})</th><th /></tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={String(o.id)}>
                <td>{fmtDate(Number(o.timestamp))}</td>
                <td className={o.isBuy ? "up" : "down"}>{o.isBuy ? "Buy" : "Sell"}</td>
                <td>{fmtPrice(o.price)}</td>
                <td>{fmtAmount(o.amount, m.baseDecimals, 6)}</td>
                <td>{fmtAmount(quoteFor(o.amount, o.price, m.baseDecimals, m.quoteDecimals), m.quoteDecimals, 2)}</td>
                <td>
                  <button className="link" onClick={() => send(`Cancel order #${o.id}`, { address: m.matchMaker, abi: matchMakerAbi, functionName: "cancelOrder", args: [o.id] })}>
                    Cancel
                  </button>
                </td>
              </tr>
            ))}
            {!orders.length && <tr><td colSpan={6} className="empty">No open orders</td></tr>}
          </tbody>
        </table>
      ) : tab === "history" ? (
        <table>
          <thead>
            <tr><th>Time</th><th>Side</th><th>Role</th><th>Price</th><th>Size ({m.baseSymbol})</th><th>Tx</th></tr>
          </thead>
          <tbody>
            {mine.map((f) => {
              const taker = f.taker.toLowerCase() === me;
              const buy = taker ? f.takerIsBuy : !f.takerIsBuy;
              return (
                <tr key={`${f.tx}${f.logIndex}`}>
                  <td>{fmtDate(f.ts)}</td>
                  <td className={buy ? "up" : "down"}>{buy ? "Buy" : "Sell"}</td>
                  <td>{taker ? "Taker" : "Maker"}</td>
                  <td>{fmtPrice(f.price)}</td>
                  <td>{fmtNum(toNum(f.base, m.baseDecimals), 6)}</td>
                  <td className="mono muted">{f.tx.slice(0, 10)}…</td>
                </tr>
              );
            })}
            {!mine.length && <tr><td colSpan={6} className="empty">No trades in the scanned range</td></tr>}
          </tbody>
        </table>
      ) : (
        <table>
          <thead>
            <tr><th>Token</th><th>Available</th><th>In orders</th><th>Pending reward</th><th /></tr>
          </thead>
          <tbody>
            {([["base", m.baseSymbol, m.baseDecimals, baseBal], ["quote", m.quoteSymbol, m.quoteDecimals, quoteBal]] as const).map(([k, sym, dec, b]) => (
              <tr key={k}>
                <td>{sym}</td>
                <td>{fmtAmount(b?.available, dec, 6)}</td>
                <td>{fmtAmount(b?.locked, dec, 6)}</td>
                <td>{fmtAmount(b?.pendingReward, dec, 6)}</td>
                <td>
                  <button className="link" onClick={() => onDeposit(k, "deposit")}>Deposit</button>{" "}
                  <button className="link" onClick={() => onDeposit(k, "withdraw")}>Withdraw</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
