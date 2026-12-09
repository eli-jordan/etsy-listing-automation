import { CHIPS, chip } from "./styles";

/** A phone list's Status filter: All, then one chip with its count per status
 * some item has (and the chosen one), in the order `labels` lists them. */
export function StatusChips<S extends string>({
  statuses,
  labels,
  value,
  onChange,
}: {
  /** Each item's status, one entry per item. */
  statuses: S[];
  labels: Record<S, string>;
  value: "all" | S;
  onChange: (next: "all" | S) => void;
}) {
  const counts = new Map<S, number>();
  for (const status of statuses) counts.set(status, (counts.get(status) ?? 0) + 1);
  const shown = (Object.keys(labels) as S[]).filter(
    (status) => counts.has(status) || status === value,
  );
  const chips: { key: "all" | S; label: string; count: number }[] = [
    { key: "all", label: "All", count: statuses.length },
    ...shown.map((status) => ({
      key: status,
      label: labels[status],
      count: counts.get(status) ?? 0,
    })),
  ];
  return (
    <div className={CHIPS} role="radiogroup" aria-label="Status">
      {chips.map((item) => (
        <button
          key={item.key}
          type="button"
          role="radio"
          aria-checked={item.key === value}
          className={chip(item.key === value)}
          onClick={() => onChange(item.key)}
        >
          {item.label}
          <span className="font-medium opacity-70">{item.count}</span>
        </button>
      ))}
    </div>
  );
}
