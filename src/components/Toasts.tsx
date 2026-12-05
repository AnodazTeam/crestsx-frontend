import { useToasts } from "../lib/toasts";

export function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.status}`} onClick={() => dismiss(t.id)}>
          <div className="toast-title">{t.label}</div>
          <div className="toast-body">
            {t.status === "pending" && "Confirm in your wallet…"}
            {t.status === "submitted" && "Waiting for confirmation…"}
            {t.status === "success" && "Confirmed"}
            {t.status === "error" && t.message}
          </div>
        </div>
      ))}
    </div>
  );
}
