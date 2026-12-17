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

export const currentViewId = () => viewId;

export function nextViewId(): string {
  viewId = newViewId();
  return viewId;
}

/** Calls to the server still waiting for an answer. */
export const pendingCalls = () => pending;

export const viewHeader = () => ({ [VIEW_HEADER]: viewId });

/** `fetch`, naming the page view the call is for. It looks the global up on each call, so a
 * test's fake server answers it. */
export async function viewFetch(request: Request): Promise<Response> {
  request.headers.set(VIEW_HEADER, viewId);
  pending += 1;
  try {
    return await fetch(request);
  } finally {
    pending -= 1;
  }
}
