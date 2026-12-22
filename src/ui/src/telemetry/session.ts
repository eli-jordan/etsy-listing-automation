/** Which page view of which browser session a request belongs to. */
const VIEW_HEADER = "X-Page-View";
const SESSION_KEY = "telemetry-session";

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** One per tab, kept across reloads. */
function storedSession(): string {
  try {
    const kept = sessionStorage.getItem(SESSION_KEY);
    if (kept) return kept;
    const made = randomId();
    sessionStorage.setItem(SESSION_KEY, made);
    return made;
  } catch {
    return randomId();
  }
}

const session = storedSession();
const newViewId = () => `${session}.${randomId()}`;
let viewId = newViewId();
let pending = 0;
let reads = 0;

export const currentViewId = () => viewId;

export function nextViewId(): string {
  viewId = newViewId();
  return viewId;
}

const background = new Set<string>();

/** `fetch` for something the page may want later, so no page is kept waiting for it. */
export function backgroundFetch(url: string | Request, init?: RequestInit): Promise<Response> {
  background.add(typeof url === "string" ? new URL(url, location.href).href : url.url);
  return fetch(url, init);
}

export const inBackground = (url: string) => background.has(url);

/** Calls to the server still waiting for an answer. */
export const pendingCalls = () => pending;

/** Those of them that ask for something to show. */
export const pendingReads = () => reads;

export const viewHeader = () => ({ [VIEW_HEADER]: viewId });

/** `fetch`, naming the page view the call is for. It looks the global up on each call, so a
 * test's fake server answers it. */
export async function viewFetch(request: Request): Promise<Response> {
  request.headers.set(VIEW_HEADER, viewId);
  background.delete(request.url);
  const read = request.method === "GET" ? 1 : 0;
  pending += 1;
  reads += read;
  try {
    return await fetch(request);
  } finally {
    pending -= 1;
    reads -= read;
  }
}
