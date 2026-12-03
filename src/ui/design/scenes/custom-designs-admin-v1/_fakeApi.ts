/**
 * Fixture answers for the reads the real shell makes on mount: the shop name and the
 * Custom orders count. `api/client.ts` captures `globalThis.fetch` when it is created, so
 * this module is the first import of the layout. Anything else answers 404, which every
 * caller treats as "nothing there" (Backup reads as off).
 */
const answers: Record<string, unknown> = {
  "/api/workspace": { shop_name: "TakeAHikeTees" },
  "/api/orders": { orders: [], needs_you: 7 },
};

const realFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
  if (!url.pathname.startsWith("/api/")) return realFetch(input, init);
  const body = answers[url.pathname];
  return new Response(JSON.stringify(body ?? { detail: "not in the mockup" }), {
    status: body === undefined ? 404 : 200,
    headers: { "Content-Type": "application/json" },
  });
};

export {};
