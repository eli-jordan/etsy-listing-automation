import type { FollowUpKind, FollowUpRow, FollowUpStep, Reading } from "../../api/followUps";
import { monthDay } from "../orders/orderText";

export const READING_LABEL: Record<Reading, string> = {
  happy: "Happy",
  unhappy: "Not happy",
  question: "Question",
  unclear: "Unclear",
};

/** The status while a reply is being read in T3 Code. */
export const READING_LABEL_REPLY = "Reading reply";

/** "Sent 2 Dec", "From 6 Dec", "Off". */
export function stepNote(step: FollowUpStep): string {
  return step.at ? `${step.note} ${monthDay(step.at)}` : step.note;
}

/** The order page's Next card heading for the message due. */
export function dueTitle(kind: FollowUpKind, name: string): string {
  if (kind === "shipped") return `Send ${name} the shipped note`;
  if (kind === "delivered") return `Check in with ${name}`;
  return `Ask ${name} for a review`;
}

export function who(row: FollowUpRow): string {
  return row.buyer_first_name ?? `Order #${row.receipt}`;
}

const PLACEHOLDER = /\{([a-z_][a-z0-9_]*)\}/g;

type Segment = { text: string; placeholder: string | null };

/** A template filled as the server fills it, each filled value its own segment: a line whose
 * placeholder has no value is left out (and counted), and the blank lines around it collapse
 * to one. */
export function fillLines(
  template: string,
  values: Record<string, string | number | null | undefined>,
): { lines: Segment[][]; dropped: number } {
  const text = (name: string) => {
    const value = values[name];
    return value === null || value === undefined ? "" : String(value).trim();
  };
  const kept: Segment[][] = [];
  let dropped = 0;
  const blank = (line: Segment[] | undefined) =>
    line === undefined || line.every((s) => s.text.trim() === "");
  for (const line of template.split(/\r?\n/)) {
    const names = [...line.matchAll(PLACEHOLDER)].map((m) => m[1] ?? "");
    if (names.some((name) => text(name) === "")) {
      dropped++;
      continue;
    }
    const segments = splitLine(line, text);
    if (blank(segments) && (kept.length === 0 || blank(kept.at(-1)))) continue;
    kept.push(segments);
  }
  while (kept.length && blank(kept.at(-1))) kept.pop();
  return { lines: kept, dropped };
}

function splitLine(line: string, text: (name: string) => string): Segment[] {
  const segments: Segment[] = [];
  let at = 0;
  for (const match of line.matchAll(PLACEHOLDER)) {
    const start = match.index ?? 0;
    if (start > at) segments.push({ text: line.slice(at, start), placeholder: null });
    const name = match[1] ?? "";
    segments.push({ text: text(name), placeholder: name });
    at = start + match[0].length;
  }
  if (at < line.length) segments.push({ text: line.slice(at), placeholder: null });
  return segments;
}

/** The placeholders in `template` no follow-up fills. */
export function unknownPlaceholders(template: string, known: string[]): string[] {
  const found = [...template.matchAll(PLACEHOLDER)].map((m) => m[1] ?? "");
  return [...new Set(found.filter((name) => !known.includes(name)))];
}
