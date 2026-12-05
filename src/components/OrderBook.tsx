import { fmtNum, fmtPrice, priceDigits, toNum } from "../lib/format";

export type Level = { price: bigint; amount: bigint; orders?: bigint };

type Props = {
  asks: readonly Level[];
  bids: readonly Level[];
  baseDecimals: number;
  baseSymbol: string;
  quoteSymbol: string;
  last?: bigint;
  lastUp?: boolean;
  onPick?: (price: bigint) => void;
  rows?: number;
};

/** Ask ladder over bid ladder with cumulative depth bars. Click a row to copy its price. */
export function OrderBook({ asks, bids, baseDecimals, baseSymbol, quoteSymbol, last, lastUp, onPick, rows = 12 }: Props) {
  const a = asks.slice(0, rows);
  const b = bids.slice(0, rows);
  const cum = (ls: Level[]) => {
    let t = 0;
    return ls.map((l) => (t += toNum(l.amount, baseDecimals)));
  };
  const ca = cum(a);
  const cb = cum(b);
  const max = Math.max(ca[ca.length - 1] ?? 0, cb[cb.length - 1] ?? 0) || 1;
  const ref = toNum(a[0]?.price ?? b[0]?.price ?? last ?? 0n, 18);
  const d = priceDigits(ref);
  const spread = a[0] && b[0] ? toNum(a[0].price - b[0].price, 18) : undefined;

  const row = (l: Level, total: number, side: "ask" | "bid", i: number) => (
    <div key={`${side}${i}`} className={`ob-row ${side}`} onClick={() => onPick?.(l.price)}>
      <div className="ob-bar" style={{ width: `${(total / max) * 100}%` }} />
      <span className="ob-price">{fmtPrice(l.price, d)}</span>
      <span>{fmtNum(toNum(l.amount, baseDecimals), 4)}</span>
      <span>{fmtNum(total, 4)}</span>
    </div>
  );

  return (
    <div className="orderbook">
      <div className="ob-head">
        <span>Price ({quoteSymbol})</span>
        <span>Size ({baseSymbol})</span>
        <span>Total</span>
      </div>
      <div className="ob-asks">{a.map((l, i) => ({ l, i })).reverse().map(({ l, i }) => row(l, ca[i], "ask", i))}</div>
      <div className="ob-mid">
        <span className={lastUp === undefined ? "" : lastUp ? "up" : "down"}>{last ? fmtPrice(last, d) : "-"}</span>
        {spread !== undefined && <span className="muted">Spread {fmtNum(spread, d)} ({fmtNum((spread / ref) * 100, 3)}%)</span>}
      </div>
      <div className="ob-bids">{b.map((l, i) => row(l, cb[i], "bid", i))}</div>
      {!a.length && !b.length && <div className="empty">No orders yet</div>}
    </div>
  );
}
