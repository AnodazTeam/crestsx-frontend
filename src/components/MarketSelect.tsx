import { useState } from "react";
import { marketName, type Market } from "../hooks/useMarkets";
import { fmtPrice } from "../lib/format";

/** Dropdown of spot markets with a search box. */
export function MarketSelect({ markets, current, onSelect }: { markets: readonly Market[]; current?: Market; onSelect: (m: Market) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const list = markets.filter((m) => marketName(m).toLowerCase().includes(q.toLowerCase()) || m.matchMaker.toLowerCase() === q.toLowerCase());
  return (
    <div className="market-select">
      <button className="market-btn" onClick={() => setOpen(!open)}>
        <strong>{current ? marketName(current) : "Select market"}</strong> <span className="muted">▾</span>
      </button>
      {open && (
        <div className="dropdown" onMouseLeave={() => setOpen(false)}>
          <input autoFocus placeholder="Search symbol or address" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="dropdown-list">
            {list.map((m) => (
              <div
                key={m.matchMaker}
                className={`dropdown-item ${m.matchMaker === current?.matchMaker ? "active" : ""}`}
                onClick={() => {
                  onSelect(m);
                  setOpen(false);
                }}
              >
                <span>{marketName(m)}</span>
                <span className="muted">{fmtPrice(m.bestBidPrice || m.bestAskPrice)}</span>
              </div>
            ))}
            {!list.length && <div className="empty">No markets</div>}
          </div>
        </div>
      )}
    </div>
  );
}
