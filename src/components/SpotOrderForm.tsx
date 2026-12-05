import { useEffect, useState } from "react";
import { formatUnits } from "viem";
import { useConfig } from "wagmi";
import { readContract } from "wagmi/actions";
import { matchMakerAbi, orderBookLensAbi } from "../abi";
import type { PoolBalance } from "../hooks/useBalances";
import type { Market } from "../hooks/useMarkets";
import { useDex } from "../lib/dex";
import { baseFor, fmtAmount, fmtFee, fmtNum, parsePrice, quoteFor, safeParse, toNum } from "../lib/format";
import { useTx } from "../lib/tx";
import { AmountInput } from "./AmountInput";
import type { Level } from "./OrderBook";

type Props = {
  market: Market;
  asks: readonly Level[];
  bids: readonly Level[];
  pickedPrice?: bigint;
  baseBal?: PoolBalance;
  quoteBal?: PoolBalance;
  onDeposit: (token: "base" | "quote") => void;
};

const FEE_DEN = 100_000n;

/** Walk the book to estimate a market order. Returns what the taker receives before fees. */
function estimateMarket(levels: readonly Level[], isBuy: boolean, amountIn: bigint, bd: number, qd: number) {
  let left = amountIn;
  let out = 0n;
  let worst = 0n;
  for (const l of levels) {
    if (left <= 0n) break;
    if (isBuy) {
      const cost = quoteFor(l.amount, l.price, bd, qd, true);
      if (cost <= left) {
        out += l.amount;
        left -= cost;
      } else {
        out += baseFor(left, l.price, bd, qd);
        left = 0n;
      }
    } else {
      const take = l.amount < left ? l.amount : left;
      out += quoteFor(take, l.price, bd, qd);
      left -= take;
    }
    worst = l.price;
  }
  return { out, filledAll: left === 0n, worst };
}

export function SpotOrderForm({ market: m, asks, bids, pickedPrice, baseBal, quoteBal, onDeposit }: Props) {
  const [isBuy, setIsBuy] = useState(true);
  const [type, setType] = useState<"limit" | "market">("limit");
  const [price, setPrice] = useState("");
  const [amount, setAmount] = useState("");
  const [total, setTotal] = useState("");
  const [slippage, setSlippage] = useState("0.5");
  const [busy, setBusy] = useState(false);
  const { account, chainId, dep } = useDex();
  const { send } = useTx();
  const config = useConfig();
  const bd = m.baseDecimals;
  const qd = m.quoteDecimals;

  useEffect(() => {
    if (pickedPrice) setPrice(formatUnits(pickedPrice, 18));
  }, [pickedPrice]);
  useEffect(() => {
    setPrice("");
    setAmount("");
    setTotal("");
  }, [m.matchMaker]);

  const p = parsePrice(price);
  const a = safeParse(amount, bd);
  const spend = isBuy ? quoteBal?.available : baseBal?.available;
  const spendSym = isBuy ? m.quoteSymbol : m.baseSymbol;
  const spendDec = isBuy ? qd : bd;

  // Limit
  const lockQuote = p && a ? quoteFor(a, p, bd, qd, true) : undefined;
  const limitCost = isBuy ? lockQuote : a;
  // Market: buys spend quote (the "total" field), sells spend base.
  const mIn = isBuy ? safeParse(total, qd) : a;
  const est = type === "market" && mIn ? estimateMarket(isBuy ? asks : bids, isBuy, mIn, bd, qd) : undefined;
  const estNet = est ? est.out - (est.out * m.takerFeeRate) / FEE_DEN : undefined;
  const slip = Number(slippage) || 0;
  const minOut = estNet !== undefined ? (estNet * BigInt(Math.round((100 - slip) * 100))) / 10_000n : undefined;

  const cost = type === "limit" ? limitCost : mIn;
  const insufficient = cost !== undefined && spend !== undefined && cost > spend;
  const tooSmall = type === "limit" && lockQuote !== undefined && lockQuote < m.minOrderQuote;
  const valid = type === "limit" ? !!p && !!a : !!mIn && !!est?.out;

  function setPct(pct: number) {
    if (!spend) return;
    const part = (spend * BigInt(pct)) / 100n;
    if (type === "market" && isBuy) setTotal(formatUnits(part, qd));
    else if (isBuy) {
      if (p) setAmount(formatUnits(baseFor(part, p, bd, qd), bd));
    } else setAmount(formatUnits(part, bd));
  }

  async function submit() {
    setBusy(true);
    try {
      const side = isBuy ? "Buy" : "Sell";
      if (type === "limit" && p && a) {
        const hint = (await readContract(config, {
          address: dep!.orderBookLens, abi: orderBookLensAbi, functionName: "findHint", args: [m.matchMaker, isBuy, p], chainId,
        })) as bigint;
        const ok = await send(`${side} ${amount} ${m.baseSymbol} @ ${price}`, {
          address: m.matchMaker, abi: matchMakerAbi, functionName: "placeLimitOrder", args: [isBuy, p, a, hint],
        });
        if (ok) setAmount("");
      } else if (mIn && minOut !== undefined) {
        const label = isBuy ? `Market buy with ${total} ${m.quoteSymbol}` : `Market sell ${amount} ${m.baseSymbol}`;
        const ok = await send(label, { address: m.matchMaker, abi: matchMakerAbi, functionName: "placeMarketOrder", args: [isBuy, mIn, minOut] });
        if (ok) {
          setAmount("");
          setTotal("");
        }
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="order-form">
      <div className="side-toggle">
        <button className={isBuy ? "buy active" : "buy"} onClick={() => setIsBuy(true)}>
          Buy
        </button>
        <button className={!isBuy ? "sell active" : "sell"} onClick={() => setIsBuy(false)}>
          Sell
        </button>
      </div>
      <div className="tabs small">
        <button className={type === "limit" ? "active" : ""} onClick={() => setType("limit")}>
          Limit
        </button>
        <button className={type === "market" ? "active" : ""} onClick={() => setType("market")}>
          Market
        </button>
      </div>
      <div className="avail">
        <span className="muted">Available</span>
        <span>
          {fmtAmount(spend, spendDec, 6)} {spendSym}{" "}
          <button className="link" onClick={() => onDeposit(isBuy ? "quote" : "base")}>
            Deposit
          </button>
        </span>
      </div>
      {type === "limit" && <AmountInput label="Price" value={price} onChange={setPrice} suffix={m.quoteSymbol} />}
      {type === "market" && isBuy ? (
        <AmountInput label="Spend" value={total} onChange={setTotal} suffix={m.quoteSymbol} />
      ) : (
        <AmountInput label="Amount" value={amount} onChange={setAmount} suffix={m.baseSymbol} />
      )}
      <div className="pct">
        {[25, 50, 75, 100].map((x) => (
          <button key={x} onClick={() => setPct(x)}>
            {x}%
          </button>
        ))}
      </div>
      {type === "limit" ? (
        <div className="kv">
          <span>Total</span>
          <span>{lockQuote !== undefined ? `${fmtAmount(lockQuote, qd, 6)} ${m.quoteSymbol}` : "-"}</span>
          <span>Fee (maker / taker)</span>
          <span>{fmtFee(m.makerFeeRate)} / {fmtFee(m.takerFeeRate)}</span>
        </div>
      ) : (
        <>
          <div className="kv">
            <span>Est. receive</span>
            <span>{estNet !== undefined ? `${fmtAmount(estNet, isBuy ? bd : qd, 6)} ${isBuy ? m.baseSymbol : m.quoteSymbol}` : "-"}</span>
            <span>Worst price</span>
            <span>{est?.worst ? fmtNum(toNum(est.worst, 18), 6) : "-"}</span>
            <span>Taker fee</span>
            <span>{fmtFee(m.takerFeeRate)}</span>
          </div>
          <AmountInput label="Max slippage %" value={slippage} onChange={setSlippage} />
          {est && !est.filledAll && <p className="note warn">Not enough liquidity in view for the whole order; the rest stays in your balance.</p>}
        </>
      )}
      {tooSmall && <p className="note warn">Minimum order is {fmtAmount(m.minOrderQuote, qd)} {m.quoteSymbol}.</p>}
      <button className={`wide ${isBuy ? "buy-btn" : "sell-btn"}`} disabled={!account || !valid || insufficient || tooSmall || busy} onClick={submit}>
        {!account ? "Connect wallet" : insufficient ? `Insufficient ${spendSym}` : `${isBuy ? "Buy" : "Sell"} ${m.baseSymbol}`}
      </button>
    </div>
  );
}
