import { Header } from "./components/Header";
import { Toasts } from "./components/Toasts";
import { useDex } from "./lib/dex";
import { useRoute } from "./lib/route";
import { Futures } from "./pages/Futures";
import { Home } from "./pages/Home";
import { Portfolio } from "./pages/Portfolio";
import { Referral } from "./pages/Referral";
import { Spot } from "./pages/Spot";
import { Warrants } from "./pages/Warrants";

export function App() {
  const [page = "home", arg] = useRoute();
  const { dep, chainId, wrongNetwork } = useDex();
  return (
    <div className="app">
      <Header page={page} />
      {wrongNetwork && <div className="banner warn">Your wallet is on a network where this DEX is not deployed. Switch network to trade.</div>}
      <main>
        {page === "home" ? (
          <Home />
        ) : !dep ? (
          <div className="empty page">
            No deployment for chain {chainId}. Run the deploy script, then <code>npm run sync</code> in frontend/.
          </div>
        ) : page === "futures" ? (
          <Futures id={arg} />
        ) : page === "warrants" ? (
          <Warrants />
        ) : page === "pools" || page === "portfolio" ? (
          <Portfolio />
        ) : page === "referral" ? (
          <Referral />
        ) : (
          <Spot id={arg} />
        )}
      </main>
      <Toasts />
    </div>
  );
}
