import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

export type Toast = { id: number; label: string; status: "pending" | "submitted" | "success" | "error"; message?: string; hash?: string };

type Ctx = { toasts: Toast[]; push: (t: Omit<Toast, "id">) => number; update: (id: number, t: Partial<Toast>) => void; dismiss: (id: number) => void };
const ToastCtx = createContext<Ctx | null>(null);

let nextId = 1;
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const push = useCallback((t: Omit<Toast, "id">) => {
    const id = nextId++;
    setToasts((ts) => [...ts.slice(-4), { ...t, id }]);
    return id;
  }, []);
  const update = useCallback(
    (id: number, patch: Partial<Toast>) => {
      setToasts((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      if (patch.status === "success") setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );
  return <ToastCtx.Provider value={{ toasts, push, update, dismiss }}>{children}</ToastCtx.Provider>;
}

export function useToasts() {
  const c = useContext(ToastCtx);
  if (!c) throw new Error("ToastProvider missing");
  return c;
}
