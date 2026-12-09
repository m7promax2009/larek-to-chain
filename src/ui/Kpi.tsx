import { money, short } from "./format";
import { useCountUp } from "./motion";

interface Props {
  label: string;
  /** Money in tiyin-free sums; animated on change. */
  value?: number;
  /** Plain text instead of money. */
  text?: string;
  tone?: "cash" | "bad" | "pocket";
}

export function Kpi({ label, value = 0, text, tone }: Props) {
  const ref = useCountUp<HTMLElement>(value, short);
  return (
    <div className={`kpi ${tone ? `kpi--${tone}` : ""}`}>
      <dt>{label}</dt>
      {text === undefined ? (
        // Text is owned by the count-up tween (set on mount too), so React never fights it.
        <dd ref={ref} title={money(value)} />
      ) : (
        <dd>{text}</dd>
      )}
    </div>
  );
}
