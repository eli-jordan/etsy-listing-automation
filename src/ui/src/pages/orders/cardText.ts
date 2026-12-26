import type { OrderRow } from "../../api/orders";
import { daysAfter, nextLine } from "./orderText";

/** What the phone list's card says of an order, each thing once. */

/** The step to take, or where the order stands. A date at risk is named by its step, as the
 * desktop row's button is, until a message on its way takes the step's place. */
export const cardTitle = (row: OrderRow) => (toExtend(row) ? "Extend ship-by date" : row.label);

const toExtend = ({ next_step }: OrderRow) => next_step.kind === "ship_by" && !next_step.message;

/** What the card's colour says: a date at risk, something that needs a look, or its status. */
export type CardLook = "late" | "warn" | OrderRow["group"];

export function lookOf(row: OrderRow): CardLook {
  if (row.ship_by_risk) return "late";
  return row.tone === "warn" || row.tone === "error" ? "warn" : row.group;
}

export type Standing = { words: string; late: boolean };

const days = (count: number) => (count === 1 ? "1 day" : `${count} days`);

/** How the day it shipped, or the one Printify expects, compares with Etsy's ship-by date. An
 * order at risk for another reason, such as one on hold, is never called early. */
export function standing(row: OrderRow): Standing | null {
  const ships = row.shipped_at ?? row.printify_ships_at;
  const late = ships && row.ship_by ? daysAfter(ships, row.ship_by) : null;
  if (late !== null && late > 0) return { words: `${days(late)} late`, late: !row.shipped_at };
  if (row.ship_by_risk) return { words: "At risk", late: true };
  if (late === null) return null;
  return { words: late === 0 ? "On time" : `${days(-late)} early`, late: false };
}

const CARRIED = /^With (.+)$/;

/** Who carries a shipped order, which goes with its date. */
export function carrier(row: OrderRow): string | null {
  return row.shipped_at ? (CARRIED.exec(nextLine(row))?.[1] ?? null) : null;
}

/** Whether `next` only says `title` again: "Pick a proof", then "Pick the design for Hannah's
 * proof". Its name stands for the title's "buyer", and a number is always news. */
function repeats(title: string, next: string): boolean {
  if (/\d/.test(next)) return false;
  const said = next.toLowerCase();
  const words = title.toLowerCase().split(" ");
  return words
    .filter((word) => word.length > 2 && word !== "buyer")
    .every((word) => said.includes(word));
}

/** The line under the item, when it adds to the title and the dates. */
export function cardNote(row: OrderRow): string | null {
  const next = nextLine(row).replace(/\.$/, "");
  if (next === "" && toExtend(row)) return "Will ship late: move the date on Etsy";
  if (next === "" || carrier(row) !== null || row.next_step.kind === "printify_approval")
    return null;
  return repeats(cardTitle(row), next) ? null : next;
}
