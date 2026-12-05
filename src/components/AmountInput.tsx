import { formatUnits } from "viem";

type Props = {
  label?: string;
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
  max?: bigint;
  decimals?: number;
  placeholder?: string;
};

export function AmountInput({ label, value, onChange, suffix, max, decimals = 18, placeholder = "0.0" }: Props) {
  return (
    <label className="field">
      {label && <span className="field-label">{label}</span>}
      <div className="input-row">
        <input inputMode="decimal" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} />
        {max !== undefined && (
          <button type="button" className="link" onClick={() => onChange(formatUnits(max, decimals))}>
            Max
          </button>
        )}
        {suffix && <span className="suffix">{suffix}</span>}
      </div>
    </label>
  );
}
