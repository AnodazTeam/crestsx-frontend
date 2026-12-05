import { useState } from "react";
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import { supportedChains } from "../config/chains";
import { useDex } from "../lib/dex";
import { shortAddr } from "../lib/format";
import { useTheme } from "../lib/theme";

function ThemeButton() {
  const { theme, toggle } = useTheme();
  return (
    <button className="chip icon-btn" onClick={toggle} title={theme === "light" ? "Dark mode" : "Light mode"} aria-label="Toggle theme">
      {theme === "light" ? (
        <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
      ) : (
        <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4m11.4-11.4 1.4-1.4" /></svg>
      )}
    </button>
  );
}

const NAV = [
  ["trade", "Trade"],
  ["futures", "Futures"],
  ["warrants", "Warrants"],
  ["pools", "Pools"],
  ["referral", "Referral"],
] as const;

export function Header({ page }: { page: string }) {
  return (
    <header className="header">
      <a className="brand" href="#/">
        <span className="brand-mark">CX</span>
        <span className="brand-name">CrestsX</span>
      </a>
      <nav>
        {NAV.map(([k, label]) => (
          <a key={k} href={`#/${k}`} className={page === k || (k === "trade" && page === "spot") || (k === "pools" && page === "portfolio") ? "active" : ""}>
            {label}
          </a>
        ))}
      </nav>
      <div className="header-right">
        <ThemeButton />
        <NetworkButton />
        <ConnectButton />
      </div>
    </header>
  );
}

function NetworkButton() {
  const { isConnected } = useConnection();
  const { chainId, wrongNetwork } = useDex();
  const { mutate: switchChain } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const current = supportedChains.find((c) => c.id === chainId);
  if (!isConnected && supportedChains.length < 2) return <span className="chip">{current?.name ?? `Chain ${chainId}`}</span>;
  return (
    <div className="market-select">
      <button className={`chip ${wrongNetwork ? "warn" : ""}`} onClick={() => setOpen(!open)}>
        {wrongNetwork ? "Wrong network" : current?.name ?? `Chain ${chainId}`} ▾
      </button>
      {open && (
        <div className="dropdown right" onMouseLeave={() => setOpen(false)}>
          {supportedChains.map((c) => (
            <div key={c.id} className="dropdown-item" onClick={() => (switchChain({ chainId: c.id }), setOpen(false))}>
              {c.name}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ConnectButton() {
  const { address, isConnected } = useConnection();
  const connectors = useConnectors();
  const { mutate: connect, isPending, error } = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const [open, setOpen] = useState(false);

  if (isConnected)
    return (
      <button className="chip" onClick={() => disconnect()} title="Disconnect">
        {shortAddr(address)}
      </button>
    );
  // Prefer wallets announced through EIP-6963; the generic "Injected" entry only when nothing else is found.
  const list = connectors.filter((c) => c.id !== "injected" || connectors.length === 1);
  return (
    <div className="market-select">
      <button className="primary" disabled={isPending} onClick={() => (list.length === 1 ? connect({ connector: list[0] }) : setOpen(!open))}>
        {isPending ? "Connecting…" : "Connect wallet"}
      </button>
      {open && (
        <div className="dropdown right" onMouseLeave={() => setOpen(false)}>
          {list.map((c) => (
            <div key={c.uid} className="dropdown-item" onClick={() => (connect({ connector: c }), setOpen(false))}>
              {c.icon && <img src={c.icon} alt="" width={18} height={18} />} {c.name}
            </div>
          ))}
          {!list.length && <div className="empty">No browser wallet found. Install MetaMask or Rabby.</div>}
        </div>
      )}
      {error && <div className="err-tip">{error.message.split("\n")[0]}</div>}
    </div>
  );
}
