import type { PriceRow } from "./comparison";

function difference(before: string | null, after: string | null): string {
  if (before === null || after === null) return "no change";
  const currency = after.split(" ").pop() ?? "";
  const delta = Number.parseFloat(after) - Number.parseFloat(before);
  if (delta === 0) return "no change";
  const sign = delta > 0 ? "+" : "−";
  return `${sign}${Math.abs(delta)} ${currency}`;
}

function afterTone(row: PriceRow): string {
  if (row.belowCost) return " dv-bad";
  return row.changed ? " text-accent-700 font-bold" : "";
}

export function PriceTable({ rows }: { rows: PriceRow[] }) {
  if (rows.length === 0) return null;

  return (
    <div className="dv-prices">
      <table>
        <thead>
          <tr>
            <th scope="col">Size</th>
            <th scope="col">On Etsy now</th>
            <th scope="col">After apply</th>
            <th scope="col">Difference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.size}>
              <th scope="row">{row.size}</th>
              <td className="tabular-nums">{row.before ?? "—"}</td>
              <td className={`tabular-nums ${afterTone(row)}`}>
                {row.after ?? "—"}
                {row.belowCost && " · below cost"}
              </td>
              <td className="tabular-nums">{difference(row.before, row.after)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
