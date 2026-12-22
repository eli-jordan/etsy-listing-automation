// The buyer simulator (etsy-listings simulator) serves Etsy-shaped pages from a test app on
// this computer. A tab on one of them talks to that app, never to the seller's own.
import type { AppClient } from "./api";

export const SIMULATOR_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** The page's own app, when it is a simulator page: its origin. */
export function simulatorApp(pageUrl: string | undefined): string | null {
  if (!pageUrl) return null;
  try {
    const url = new URL(pageUrl);
    return url.protocol === "http:" && SIMULATOR_HOSTS.has(url.hostname) ? url.origin : null;
  } catch {
    return null;
  }
}

/** The seller's app itself when it says it is a buyer simulator: its own pages stand in for
 * Etsy's, so nothing it asks for is done on the real shop. Throws when the app doesn't say: a
 * simulator holds a copy of the real orders, so a guess could message a real buyer. */
export async function ownSimulator(app: Pick<AppClient, "version">, appUrl: string): Promise<string | null> {
  const { simulator } = await app.version();
  return simulator ? new URL(appUrl).origin : null;
}

/** A buyer simulator whose page Chrome showed, and when. */
export interface SeenSimulator {
  origin: string;
  at: number;
}

/** A simulator's page open in the last twelve hours: the minute poll also sends the messages
 * approved in its app. */
const SIMULATOR_FOR_MS = 12 * 3_600_000;

export function recentSimulator(seen: SeenSimulator | null, now: number, sellersApp: string): string | null {
  if (!seen || now - seen.at >= SIMULATOR_FOR_MS || seen.origin === sellersApp) return null;
  return seen.origin;
}

/** The simulator page says so in a meta tag; any other localhost page is left alone. */
export const isSimulatorPage = (doc: Document) =>
  doc.querySelector('meta[name="studio-assist-simulator"]') !== null;

/** What the page and the content script tell each other (src/ui/src/simulator/events.ts). */
export const CHECK_NOW_EVENT = "studio-assist:check-now";
export const CHECKED_EVENT = "studio-assist:checked";
