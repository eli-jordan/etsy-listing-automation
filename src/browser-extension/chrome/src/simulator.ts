// The buyer simulator (etsy-listings simulator) serves Etsy-shaped pages from a test app on
// this computer. A tab on one of them talks to that app, never to the seller's own.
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

/** The simulator page says so in a meta tag; any other localhost page is left alone. */
export const isSimulatorPage = (doc: Document) =>
  doc.querySelector('meta[name="studio-assist-simulator"]') !== null;

/** What the page and the content script tell each other (src/ui/src/simulator/events.ts). */
export const CHECK_NOW_EVENT = "studio-assist:check-now";
export const CHECKED_EVENT = "studio-assist:checked";
