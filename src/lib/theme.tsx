import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";

/** CrestsX colours (from the original crestsx-frontend: Tailwind sky as primary, slate dark mode). */
export const palette = {
  light: { bg: "#ffffff", text: "#475569", grid: "#f1f5f9", border: "#e2e8f0", up: "#16a34a", down: "#dc2626" },
  dark: { bg: "#020817", text: "#94a3b8", grid: "#0f172a", border: "#1e293b", up: "#22c55e", down: "#ef4444" },
} as const;

const KEY = "crestsx.theme";
const Ctx = createContext<{ theme: Theme; toggle: () => void }>({ theme: "light", toggle: () => {} });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem(KEY) as Theme) || "light");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(KEY, theme);
  }, [theme]);
  return <Ctx.Provider value={{ theme, toggle: () => setTheme((t) => (t === "light" ? "dark" : "light")) }}>{children}</Ctx.Provider>;
}

export const useTheme = () => useContext(Ctx);
