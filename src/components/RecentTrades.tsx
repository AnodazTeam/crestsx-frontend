import type { Fill } from "../lib/fills";
import { fmtNum, fmtPrice, fmtTime, priceDigits, toNum } from "../lib/format";

export function RecentTrades({ fills, baseDecimals, baseSymbol }: { fills: Fill[] | undefined; baseDecimals: number; baseSymbol: string }) {
  const recent = (fills ?? []).slice(-40).reverse();
  const d = priceDigits(toNum(recent[0]?.price ?? 0n, 18));
  return (
    <div className="trades">
      <div className="ob-head">
        <span>Price</span>
        <span>Size ({baseSymbol})</span>
        <span>Time</span>
      </div>
      {recent.map((f) => (
        <div key={`${f.tx}${f.logIndex}`} className="ob-row">
          <span className={f.takerIsBuy ? "up" : "down"}>{fmtPrice(f.price, d)}</span>
          <span>{fmtNum(toNum(f.base, baseDecimals), 4)}</span>
          <span className="muted">{fmtTime(f.ts)}</span>
        </div>
      ))}
      {!recent.length && <div className="empty">No trades yet</div>}
    </div>
  );
}
