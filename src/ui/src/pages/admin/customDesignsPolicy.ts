import type { ProviderBalances } from "../../api/providerBalances";
import type { WorkspaceSettings } from "../../api/workspaceSettings";

// The Custom designs section's arithmetic: whole numbers, dollars, and Kittl's credits a
// day against the reserve as the custom-order-design skill counts them.

type CustomDesigns = WorkspaceSettings["custom_designs"];

export const usd = (value: number) => `$${value.toFixed(2)}`;

/** A whole number of at least `min`, or null. */
export function wholeOf(text: string, min = 0): number | null {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) && Number(trimmed) >= min ? Number(trimmed) : null;
}

export const wholeProblem = (min: number) => `A whole number, ${min} or more.`;

export type ProviderOrder = "kittl,kie" | "kie,kittl" | "kittl" | "kie";

export const PROVIDER_ORDERS: readonly { value: ProviderOrder; label: string }[] = [
  { value: "kittl,kie", label: "Kittl, then Kie" },
  { value: "kie,kittl", label: "Kie, then Kittl" },
  { value: "kittl", label: "Kittl only" },
  { value: "kie", label: "Kie only" },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Kittl's credits a day until they renew, as the skill counts them (a part day is a day);
 * null without a current balance. */
export function kittlPerDay(balances: ProviderBalances | null, now: number): number | null {
  const kittl = balances?.kittl;
  if (!kittl?.expires) return null;
  const left = Date.parse(kittl.expires) - now;
  if (left <= 0) return null;
  return kittl.remaining / Math.max(1, Math.ceil(left / DAY_MS));
}

/** The provider order and the Kittl reserve as they stand on the page, which the tab's
 * warning follows while they are edited. */
export type ProviderChoice = { order: ProviderOrder; reserve: number };

export function providerChoiceOf(settings: CustomDesigns): ProviderChoice {
  const joined = (settings.providers ?? ["kittl", "kie"]).join(",");
  const order = PROVIDER_ORDERS.find((o) => o.value === joined)?.value ?? "kittl,kie";
  return { order, reserve: settings.kittl_reserve_per_day ?? 10 };
}

/** Whether Kie goes first today because Kittl's credits a day are under the reserve. */
export function kittlUnderReserve(
  choice: ProviderChoice,
  balances: ProviderBalances | null,
  now: number,
): boolean {
  const perDay = kittlPerDay(balances, now);
  return (
    choice.order === "kittl,kie" && choice.reserve > 0 && perDay !== null && perDay < choice.reserve
  );
}
