import type { PriceRow } from "./comparison";

function difference(before: string | null, after: string | null): string {
  if (before === null || after === null) return "no change";
  const currency = after.split(" ").pop() ?? "";
  const delta = Number.parseFloat(after) - Number.parseFloat(before);
  if (delta === 0) return "no change";
  const sign = delta > 0 ? "+" : "−";
  return `${sign}${Math.abs(delta)} ${currency}`;
}

/** Every cell: a rule under each row but the last. */
const CELL =
  "[border-bottom:1px_solid_var(--color-divider)] py-[7px] px-[12px] text-left [tr:last-child>&]:[border-bottom:0] phone:py-[9px] phone:pr-[8px]";
/** The size column, inset to the phone's gutter. */
const FIRST = `${CELL} phone:pl-3`;
const REST = `${CELL} phone:pl-[8px]`;
const HEAD = "eyebrow bg-neutral-200 phone:leading-[1.25] phone:align-bottom";
/** On a phone, four columns fit without a sideways scroll: only the third wraps. */
const NUMBER = `${REST} tabular-nums phone:whitespace-nowrap`;

function afterTone(row: PriceRow): string {
  if (row.belowCost) return "font-bold text-danger-700";
  return row.changed ? " text-accent-700 font-bold" : "";
}

export function PriceTable({ rows }: { rows: PriceRow[] }) {
  if (rows.length === 0) return null;

  return (
    <div className="dv-prices overflow-x-auto rounded-sm border border-divider bg-neutral-100">
      <table className="w-full min-w-[460px] border-collapse text-md phone:min-w-0">
        <thead>
          <tr>
            <th scope="col" className={`${HEAD} ${FIRST}`}>
              Size
            </th>
            <th scope="col" className={`${HEAD} ${REST}`}>
              On Etsy now
            </th>
            <th scope="col" className={`${HEAD} ${REST}`}>
              After apply
            </th>
            <th scope="col" className={`${HEAD} ${REST}`}>
              Difference
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.size}>
              <th scope="row" className={FIRST}>
                {row.size}
              </th>
              <td className={NUMBER}>{row.before ?? "—"}</td>
              <td className={`${REST} tabular-nums ${afterTone(row)}`}>
                {row.after ?? "—"}
                {row.belowCost && " · below cost"}
              </td>
              <td className={NUMBER}>{difference(row.before, row.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
