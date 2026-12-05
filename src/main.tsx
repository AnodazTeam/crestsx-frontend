import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { WagmiProvider } from "wagmi";
import { App } from "./App";
import { DexProvider } from "./lib/dex";
import { captureRefFromUrl } from "./lib/referral";
import { ToastProvider } from "./lib/toasts";
import { config } from "./wagmi";
import "@fontsource-variable/inter";
import "./styles.css";
import { ThemeProvider } from "./lib/theme";

captureRefFromUrl();
const queryClient = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WagmiProvider config={config}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
        <DexProvider>
          <ToastProvider>
            <App />
          </ToastProvider>
        </DexProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>,
);
