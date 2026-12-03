/**
 * Fixture answers for the reads the real editor parts make on mount: the shell's shop
 * name, the deploy control's runs, the artwork strip's garment profiles and design
 * library, and the Buyer messages tab's files, preview and file writes, kept in memory.
 * `api/client.ts` captures `globalThis.fetch` when it is created, so this module is the
 * first import of the layout. Anything else answers 404, which every caller treats as
 * "nothing there".
 */
import { DEFAULTS, FILES, LISTING, MESSAGES, ORDER_PLACEHOLDERS, QUESTION_PLACEHOLDERS, SAMPLES } from "./_fixtures";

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

type File = {
  ref: string;
  title: string;
  summary: string | null;
  targets: string[];
  message: null;
  body: string;
  revision: string;
  default_body: string | null;
  edited: boolean;
  used_by_others: number;
};

const files = new Map<string, File>(
  FILES.map((f) => [
    f.ref,
    {
      ref: f.ref,
      title: f.title,
      summary: f.summary || null,
      targets: [...f.targets],
      message: null,
      body: f.body,
      revision: "r1",
      default_body: f.defaultBody ?? null,
      edited: false,
      used_by_others: f.usedBy,
    },
  ]),
);

function messages() {
  return {
    kinds: MESSAGES.map((m) => ({ kind: m.kind, title: m.title, default_ref: DEFAULTS[m.kind] })),
    messages: [],
    files: [...files.values()],
    placeholders: { order: ORDER_PLACEHOLDERS, questions: QUESTION_PLACEHOLDERS },
    samples: SAMPLES.map((s) => ({ id: s.id, label: s.label })),
  };
}

/** The app's fill rule: a line whose placeholder has no value is left out. */
function preview({ text, sample }: { text: string; sample: string | null }) {
  const values = SAMPLES.find((s) => s.id === sample)?.values ?? {};
  const lines = text.split("\n");
  const kept = lines.filter((line) =>
    [...line.matchAll(/\{([a-z_]+)\}/g)].every((m) => (values[m[1] ?? ""] ?? "") !== ""),
  );
  const tidy = kept.filter((line, i) => line.trim() !== "" || (kept[i - 1] ?? "").trim() !== "");
  return {
    lines: tidy.map((line) =>
      line
        .split(/(\{[a-z_]+\})/)
        .filter((part) => part !== "")
        .map((part) => {
          const key = /^\{([a-z_]+)\}$/.exec(part)?.[1] ?? null;
          return { text: key ? (values[key] ?? "") : part, placeholder: key };
        }),
    ),
    dropped: lines.length - kept.length,
  };
}

function saved(ref: string, change: (file: File) => Partial<File>) {
  const file = files.get(ref);
  if (!file) return undefined;
  const next = { ...file, ...change(file), revision: `${file.revision}+` };
  next.edited = next.default_body !== null && next.body !== next.default_body;
  files.set(ref, next);
  return next;
}

function created({ kind, body }: { kind: string; body: string }) {
  let n = 2;
  while (files.has(`common-copy/buyer-message-${kind}-${n}.md`)) n += 1;
  const title = MESSAGES.find((m) => m.kind === kind)?.title ?? kind;
  const file: File = {
    ref: `common-copy/buyer-message-${kind}-${n}.md`,
    title: `${title} ${n}`,
    summary: null,
    targets: ["buyer-message"],
    message: null,
    body,
    revision: "r1",
    default_body: null,
    edited: false,
    used_by_others: 0,
  };
  files.set(file.ref, file);
  return file;
}

const base = `/api/listings/${LISTING}/buyer-messages`;
type Body = { ref: string; body: string; kind: string; text: string; sample: string | null };
const writes: Record<string, (body: Body) => unknown> = {
  [`${base}/preview`]: preview,
  [`${base}/files`]: created,
  [`${base}/files/save`]: (b) => saved(b.ref, () => ({ body: b.body })),
  [`${base}/files/target`]: (b) =>
    saved(b.ref, (f) => ({ targets: [...f.targets, "buyer-message"] })),
  [`${base}/files/reset`]: (b) => saved(b.ref, (f) => ({ body: f.default_body ?? f.body })),
};

function answer(path: string, method: string, body: string | null): unknown {
  if (method === "POST") return writes[path]?.(JSON.parse(body ?? "{}") as Body);
  if (path === base) return messages();
  return answers[path];
}

const realFetch = globalThis.fetch.bind(globalThis);

globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const request =
    input instanceof Request
      ? input
      : new Request(new URL(String(input), window.location.href), init);
  const url = new URL(request.url, window.location.href);
  if (!url.pathname.startsWith("/api/")) return realFetch(input, init);
  const body = request.method === "POST" ? await request.text() : null;
  const found = answer(url.pathname, request.method, body);
  return new Response(JSON.stringify(found ?? { detail: "not in the mockup" }), {
    status: found === undefined ? 404 : 200,
    headers: { "Content-Type": "application/json" },
  });
};

/** The same in-memory answers for a test, where openapi-fetch's relative URLs can't reach
 * `fetch`: spy the API module's functions onto these. */
export const fakeListingMessages = {
  read: () => structuredClone(messages()),
  preview: (text: string, sample: string | null) => preview({ text, sample }),
  write: (path: "files" | "files/save" | "files/target" | "files/reset", body: Partial<Body>) =>
    structuredClone(writes[`${base}/${path}`]?.(body as Body)) as File,
};
