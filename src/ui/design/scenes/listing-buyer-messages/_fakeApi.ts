/**
 * Fixture answers for the reads the real editor parts make on mount: the shell's shop
 * name, the deploy control's runs, and the artwork strip's garment profiles and design
 * library. `api/client.ts` captures `globalThis.fetch` when it is created, so this module
 * is the first import of the layout. Anything else answers 404, which every caller treats
 * as "nothing there".
 */
const answers: Record<string, unknown> = {
  "/api/workspace": { shop_name: "TakeAHikeTees" },
  "/api/runs": [],
  "/api/orders": { orders: [], needs_you: 7 },
  "/api/listing-designs": [],
  "/api/garment-profiles": [
    {
      name: "bella-canvas-3001",
      sizes: ["S", "M", "L", "XL", "2XL", "3XL"],
      colors: { black: "dark", ivory: "light", moss: "dark", natural: "light", navy: "dark" },
      preview_template: "folded-colour-matrix",
    },
  ],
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
