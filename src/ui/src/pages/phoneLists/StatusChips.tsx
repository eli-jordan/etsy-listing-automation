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
    <div className="m-chips" role="radiogroup" aria-label="Status">
      {chips.map((chip) => (
        <button
          key={chip.key}
          type="button"
          role="radio"
          aria-checked={chip.key === value}
          className={chip.key === value ? "m-chip m-chip--on" : "m-chip"}
          onClick={() => onChange(chip.key)}
        >
          {chip.label}
          <span className="m-chip__count">{chip.count}</span>
        </button>
      ))}
    </div>
  );
}
