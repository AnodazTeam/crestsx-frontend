import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { useReadContract, useReadContracts } from "wagmi";
import { perpEngineAbi, perpMarketAbi } from "../abi";
import { AmountInput } from "../components/AmountInput";
import { Chart } from "../components/Chart";
import { Modal } from "../components/Modal";
import { OrderBook } from "../components/OrderBook";
import { RecentTrades } from "../components/RecentTrades";
import { usePoolBalances } from "../hooks/useBalances";
import { useMarkets, type Token } from "../hooks/useMarkets";
import { usePerpAccount, usePerpBook, usePerpMarkets, usePerpOrdersOf, type PerpMarketInfo } from "../hooks/usePerps";
import { live, useDex } from "../lib/dex";
import { lastPrice, useFills } from "../lib/fills";
import { abs, fmtAmount, fmtDate, fmtNum, fmtPrice, parsePrice, priceDigits, safeParse, toNum } from "../lib/format";
import { go } from "../lib/route";
import { useTx } from "../lib/tx";

const FEE_DEN = 100_000;
const GTC = 0, IOC = 1, POST_ONLY = 2;

/** notional in quote raw units = size(1e18) * price(1e18) / (1e36 / 10^qd) */
const notional = (size: bigint, price: bigint, qd: number) => (abs(size) * price * 10n ** BigInt(qd)) / 10n ** 36n;

export function Futures({ id }: { id?: string }) {
  const { dep } = useDex();
  const { markets, isLoading } = usePerpMarkets();
  if (!dep?.perpEngine) return <div className="empty page">Perpetual futures are not deployed on this network.</div>;
  if (isLoading) return <div className="empty page">Loading futures markets…</div>;
  const m = markets.find((x) => String(x.id) === id) ?? markets[0];
  if (!m) return <div className="empty page">No futures markets yet.</div>;
  return <FuturesMarket key={m.id} m={m} markets={markets} />;
}

function useMarginToken(): Token | undefined {
  const { dep, chainId } = useDex();
  const { tokens } = useMarkets();
  const { data: pool } = useReadContract({ address: dep?.perpEngine, abi: perpEngineAbi, functionName: "marginPool", chainId, query: { enabled: !!dep?.perpEngine } });
  return [...tokens.values()].find((t) => t.pool.toLowerCase() === (pool as string | undefined)?.toLowerCase());
}

function FuturesMarket({ m, markets }: { m: PerpMarketInfo; markets: PerpMarketInfo[] }) {
  const { dep, chainId, account } = useDex();
  const { send } = useTx();
  const quote = useMarginToken();
  const qd = quote?.decimals ?? 6;
  const engine = dep!.perpEngine!;
  const stats = useReadContracts({
    contracts: [
      { address: engine, abi: perpEngineAbi, functionName: "markPrice", args: [BigInt(m.id)], chainId },
      { address: engine, abi: perpEngineAbi, functionName: "currentFundingRate", args: [BigInt(m.id)], chainId },
      { address: engine, abi: perpEngineAbi, functionName: "marketState", args: [BigInt(m.id)], chainId },
    ],
    query: live,
  });
  const mark = stats.data?.[0]?.result as bigint | undefined;
  const markErr = stats.data?.[0]?.status === "failure";
  const funding = stats.data?.[1]?.result as bigint | undefined;
  const state = stats.data?.[2]?.result as { openInterest: bigint } | undefined;
  const book = usePerpBook(m.market);
  const { data: fills } = useFills("perp", m.market);
  const last = lastPrice(fills);
  const acct = usePerpAccount();
  const [picked, setPicked] = useState<bigint>();
  const [marginModal, setMarginModal] = useState(false);
  const mine = usePerpOrdersOf(m.market);
  const me = account?.toLowerCase();
  // Old lenses have no perp views: then only orders near the top of the book (from the walk) are known.
  const myOrders = mine.supported ? mine.orders : (book.data?.walked ?? []).filter((o) => o.owner.toLowerCase() === me);
  const d = priceDigits(toNum(mark ?? last ?? 0n, 18));
  const sym = `${m.symbol}-PERP`;

  return (
    <div className="spot">
      <div className="market-bar panel">
        <div className="market-select">
          <select className="market-btn" value={m.id} onChange={(e) => go(`futures/${e.target.value}`)}>
            {markets.map((x) => (
              <option key={x.id} value={x.id}>
                {x.symbol}-PERP
              </option>
            ))}
          </select>
        </div>
        <div className="stat"><span className="big">{fmtPrice(last, d)}</span></div>
        <div className="stat">
          <span className="muted">Mark (spot TWAP)</span>
          <span>{markErr ? <span className="warn">unavailable</span> : fmtPrice(mark, d)}</span>
        </div>
        <div className="stat">
          <span className="muted">Funding / hour</span>
          <span className={funding !== undefined ? (funding > 0n ? "down" : "up") : ""}>{funding !== undefined ? `${fmtNum(toNum(funding, 18) * 100, 4)}%` : "-"}</span>
        </div>
        <div className="stat">
          <span className="muted">Open interest</span>
          <span>{state ? `${fmtNum(toNum(state.openInterest / 2n, 18), 4)} ${m.symbol}` : "-"}</span>
        </div>
        <div className="stat">
          <span className="muted">Max leverage</span>
          <span>{m.maxLeverage}x</span>
        </div>
        <div className="stat">
          <span className="muted">Fees maker / taker</span>
          <span>{fmtNum((m.makerFeeRate / FEE_DEN) * 100, 3)}% / {fmtNum((m.takerFeeRate / FEE_DEN) * 100, 3)}%</span>
        </div>
      </div>
      <div className="panel chart-panel">
        <Chart kind="perp" address={m.market} symbol={sym} baseDecimals={18} />
      </div>
      <div className="panel book-panel">
        <div className="panel-title">Order book</div>
        <OrderBook asks={book.data?.askLevels ?? []} bids={book.data?.bidLevels ?? []} baseDecimals={18} baseSymbol={m.symbol} quoteSymbol={quote?.symbol ?? ""} last={last} onPick={setPicked} />
      </div>
      <div className="panel trades-panel">
        <div className="panel-title">Recent trades</div>
        <RecentTrades fills={fills} baseDecimals={18} baseSymbol={m.symbol} />
      </div>
      <div className="panel form-panel">
        <PerpOrderForm m={m} mark={mark} picked={picked} quote={quote} freeMargin={acct.freeMargin} />
        <div className="account-box">
          <div className="panel-title">
            Margin account <button className="link right" onClick={() => setMarginModal(true)}>Transfer</button>
          </div>
          <div className="kv">
            <span>Equity</span><span>{fmtAmount(acct.equity, qd, 2)} {quote?.symbol}</span>
            <span>Margin deposited</span><span>{fmtAmount(acct.collateral, qd, 2)}</span>
            <span>Free margin</span><span>{fmtAmount(acct.freeMargin, qd, 2)}</span>
            <span>Initial / maint.</span><span>{fmtAmount(acct.initialMargin, qd, 2)} / {fmtAmount(acct.maintenanceMargin, qd, 2)}</span>
            <span>In orders</span><span>{fmtAmount(acct.orderMargin, qd, 2)}</span>
          </div>
          {acct.liquidatable && <p className="note warn">Your account is below maintenance margin and can be liquidated.</p>}
        </div>
      </div>
      <div className="panel user-panel">
        <div className="panel-title">Positions</div>
        <table>
          <thead>
            <tr><th>Market</th><th>Size</th><th>Entry</th><th>Mark</th><th>Notional</th><th>Unrealised PnL</th><th /></tr>
          </thead>
          <tbody>
            {acct.positions.filter((p) => p.size !== 0n).map((p) => {
              const pm = markets.find((x) => x.id === p.marketId);
              return <PositionRow key={p.marketId} p={p} pm={pm} qd={qd} engine={engine} onClose={(size, isBuy, worst) =>
                pm && send(`Close ${pm.symbol}-PERP`, { address: pm.market, abi: perpMarketAbi, functionName: "placeOrder", args: [isBuy, worst, size, IOC, 0n] })
              } />;
            })}
            {!acct.positions.some((p) => p.size !== 0n) && <tr><td colSpan={7} className="empty">{account ? "No open positions" : "Connect a wallet"}</td></tr>}
          </tbody>
        </table>
        <div className="panel-title">Open orders on {sym}</div>
        <table>
          <thead>
            <tr><th>Time</th><th>Side</th><th>Price</th><th>Size</th><th>Margin reserved</th><th /></tr>
          </thead>
          <tbody>
            {myOrders.map((o) => (
              <tr key={String(o.id)}>
                <td>{fmtDate(Number(o.timestamp))}</td>
                <td className={o.isBuy ? "up" : "down"}>{o.isBuy ? "Long" : "Short"}</td>
                <td>{fmtPrice(o.price, d)}</td>
                <td>{fmtAmount(o.size, 18, 4)}</td>
                <td>{fmtAmount(o.reserved, qd, 2)}</td>
                <td><button className="link" onClick={() => send(`Cancel order #${o.id}`, { address: m.market, abi: perpMarketAbi, functionName: "cancelOrder", args: [o.id] })}>Cancel</button></td>
              </tr>
            ))}
            {!myOrders.length && <tr><td colSpan={6} className="empty">{!account ? "Connect a wallet" : mine.supported ? "No open orders" : "No open orders in the top of the book"}</td></tr>}
          </tbody>
        </table>
      </div>
      {marginModal && quote && <MarginModal quote={quote} collateral={acct.collateral} free={acct.freeMargin} onClose={() => setMarginModal(false)} />}
    </div>
  );
}

function PositionRow({ p, pm, qd, engine, onClose }: {
  p: { marketId: number; size: bigint; basis: bigint }; pm?: PerpMarketInfo; qd: number; engine: `0x${string}`;
  onClose: (size: bigint, isBuy: boolean, worst: bigint) => void;
}) {
  const { chainId } = useDex();
  const { data: mark } = useReadContract({ address: engine, abi: perpEngineAbi, functionName: "markPrice", args: [BigInt(p.marketId)], chainId, query: live });
  const long = p.size > 0n;
  const entry = p.size !== 0n ? (abs(p.basis) * 10n ** BigInt(36 - qd)) / abs(p.size) : 0n;
  const value = mark ? notional(p.size, mark as bigint, qd) : undefined;
  const pnl = value !== undefined ? (long ? value - p.basis : -value - p.basis) : undefined;
  const d = priceDigits(toNum(entry, 18));
  return (
    <tr>
      <td>{pm ? `${pm.symbol}-PERP` : `#${p.marketId}`}</td>
      <td className={long ? "up" : "down"}>{long ? "Long" : "Short"} {fmtAmount(abs(p.size), 18, 4)}</td>
      <td>{fmtPrice(entry, d)}</td>
      <td>{fmtPrice(mark as bigint | undefined, d)}</td>
      <td>{fmtAmount(value, qd, 2)}</td>
      <td className={pnl !== undefined ? (pnl >= 0n ? "up" : "down") : ""}>{fmtAmount(pnl, qd, 2)}</td>
      <td>
        <button className="link" disabled={!mark} onClick={() => mark && onClose(abs(p.size), !long, long ? ((mark as bigint) * 95n) / 100n : ((mark as bigint) * 105n) / 100n)}>
          Close (market)
        </button>
      </td>
    </tr>
  );
}

function PerpOrderForm({ m, mark, picked, quote, freeMargin }: { m: PerpMarketInfo; mark?: bigint; picked?: bigint; quote?: Token; freeMargin?: bigint }) {
  const [isBuy, setIsBuy] = useState(true);
  const [type, setType] = useState<"limit" | "market">("limit");
  const [price, setPrice] = useState("");
  const [size, setSize] = useState("");
  const [postOnly, setPostOnly] = useState(false);
  const [slippage, setSlippage] = useState("1");
  const { account } = useDex();
  const { send } = useTx();
  const qd = quote?.decimals ?? 6;
  useEffect(() => {
    if (picked) setPrice(formatUnits(picked, 18));
  }, [picked]);

  const s = safeParse(size, 18);
  const slip = BigInt(Math.round((Number(slippage) || 0) * 100));
  const p = type === "limit" ? parsePrice(price) : mark ? (isBuy ? (mark * (10_000n + slip)) / 10_000n : (mark * (10_000n - slip)) / 10_000n) : undefined;
  const n = s && p ? notional(s, p, qd) : undefined;
  const margin = n !== undefined ? (n + BigInt(m.maxLeverage) - 1n) / BigInt(m.maxLeverage) : undefined;
  const outOfBand = type === "limit" && !!p && !!mark && (p > (mark * 11n) / 10n || p < (mark * 9n) / 10n);

  async function submit() {
    if (!s || !p) return;
    const tif = type === "market" ? IOC : postOnly ? POST_ONLY : GTC;
    const ok = await send(`${isBuy ? "Long" : "Short"} ${size} ${m.symbol}-PERP${type === "limit" ? ` @ ${price}` : ""}`, {
      address: m.market, abi: perpMarketAbi, functionName: "placeOrder", args: [isBuy, p, s, tif, 0n],
    });
    if (ok) setSize("");
  }

  return (
    <div className="order-form">
      <div className="side-toggle">
        <button className={isBuy ? "buy active" : "buy"} onClick={() => setIsBuy(true)}>Long</button>
        <button className={!isBuy ? "sell active" : "sell"} onClick={() => setIsBuy(false)}>Short</button>
      </div>
      <div className="tabs small">
        <button className={type === "limit" ? "active" : ""} onClick={() => setType("limit")}>Limit</button>
        <button className={type === "market" ? "active" : ""} onClick={() => setType("market")}>Market</button>
      </div>
      <div className="avail">
        <span className="muted">Free margin</span>
        <span>{fmtAmount(freeMargin, qd, 2)} {quote?.symbol}</span>
      </div>
      {type === "limit" ? (
        <AmountInput label="Price" value={price} onChange={setPrice} suffix={quote?.symbol} />
      ) : (
        <AmountInput label="Max slippage % from mark" value={slippage} onChange={setSlippage} />
      )}
      <AmountInput label="Size" value={size} onChange={setSize} suffix={m.symbol} />
      {type === "limit" && (
        <label className="check">
          <input type="checkbox" checked={postOnly} onChange={(e) => setPostOnly(e.target.checked)} /> Post only
        </label>
      )}
      <div className="kv">
        <span>Notional</span><span>{fmtAmount(n, qd, 2)} {quote?.symbol}</span>
        <span>Initial margin ({m.maxLeverage}x)</span><span>{fmtAmount(margin, qd, 2)}</span>
        {type === "market" && (<><span>Worst price</span><span>{fmtPrice(p)}</span></>)}
      </div>
      {outOfBand && <p className="note warn">Resting orders must be within 10% of the mark price.</p>}
      <button className={`wide ${isBuy ? "buy-btn" : "sell-btn"}`} disabled={!account || !s || !p || outOfBand} onClick={submit}>
        {!account ? "Connect wallet" : `${isBuy ? "Long" : "Short"} ${m.symbol}`}
      </button>
    </div>
  );
}

function MarginModal({ quote, collateral, free, onClose }: { quote: Token; collateral?: bigint; free?: bigint; onClose: () => void }) {
  const { dep } = useDex();
  const [mode, setMode] = useState<"in" | "out">("in");
  const [v, setV] = useState("");
  const { send } = useTx();
  const pool = usePoolBalances([quote.address]).get(quote.address.toLowerCase());
  const amount = safeParse(v, quote.decimals);
  const max = mode === "in" ? pool?.available : free !== undefined && free > 0n ? (collateral !== undefined && collateral < free ? collateral : free) : 0n;
  return (
    <Modal title="Futures margin" onClose={onClose}>
      <div className="tabs small">
        <button className={mode === "in" ? "active" : ""} onClick={() => setMode("in")}>Pool → margin</button>
        <button className={mode === "out" ? "active" : ""} onClick={() => setMode("out")}>Margin → pool</button>
      </div>
      <div className="kv">
        <span>Pool available</span><span>{fmtAmount(pool?.available, quote.decimals, 2)} {quote.symbol}</span>
        <span>Margin</span><span>{fmtAmount(collateral, quote.decimals, 2)}</span>
        <span>Free margin</span><span>{fmtAmount(free, quote.decimals, 2)}</span>
      </div>
      <AmountInput value={v} onChange={setV} suffix={quote.symbol} max={max !== undefined && max > 0n ? max : undefined} decimals={quote.decimals} />
      <button
        className="primary wide"
        disabled={!amount || (max !== undefined && amount > max)}
        onClick={async () => {
          const ok = await send(`${mode === "in" ? "Add" : "Remove"} ${v} ${quote.symbol} margin`, {
            address: dep!.perpEngine!, abi: perpEngineAbi, functionName: mode === "in" ? "deposit" : "withdraw", args: [amount!],
          });
          if (ok) onClose();
        }}
      >
        {mode === "in" ? "Move to margin" : "Move to pool"}
      </button>
      <p className="note muted">Margin stays inside the {quote.symbol} pool; it backs all your futures positions (cross margin). Deposit {quote.symbol} into the pool first on the Portfolio page.</p>
    </Modal>
  );
}

