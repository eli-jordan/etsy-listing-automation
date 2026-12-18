import type { PositionedListing } from "../api/calibrator";
import type { Preparation, PreparationJob, Runtime } from "../api/preparation";
import type { TemplateConfigState, TemplateSummary } from "../types";
import { fakeApi } from "./api";
import { READY } from "./marigold";

export const MODIFIED_AT = "Wed, 17 Sep 2026 18:30:00 GMT";

export function summary(over: Partial<TemplateSummary> & { name: string }): TemplateSummary {
  return {
    kind: "colour-matrix",
    colours: ["black", "moss"],
    photos: [],
    has_config: true,
    labels: [],
    status: "calibrated",
    status_reason: null,
    ...over,
  };
}

export function preparationJob(over: Partial<PreparationJob> = {}): PreparationJob {
  return {
    id: "job-1",
    template: "tee",
    kind: "prepare",
    phase: "queued",
    step: "queued",
    elapsed: 0,
    placements_completed: 0,
    config_revision: "r1",
    placements_total: 1,
    error: null,
    last_event_sequence: 0,
    queue_position: 1,
    engine_version: null,
    waiting_for_backup: false,
    ...over,
  };
}

export const RUNTIME: Runtime = {
  available: true,
  problem: null,
  engine_version: "engine",
  required_engine: "engine",
  installation_id: "installed",
  max_num_inference_steps: 50,
  max_ensemble_size: 10,
  max_image_dimension: 4096,
  update_available: false,
};

interface Stored {
  config: TemplateConfigState;
  revision: string;
}

/** What a config PUT carried. */
export interface Put {
  name: string;
  ifMatch: string | null;
  body: { config: TemplateConfigState; mask_edits: unknown[] };
}

type PutOverride = (name: string) => Promise<Response | undefined> | Response | undefined;

/**
 * The calibrator's endpoints as the server keeps them, on {@link fakeApi}: a
 * template.yaml per name in `disk` with a revision every accepted PUT advances
 * (`If-Match` checked against it), the catalog in `templates`, one preparation
 * state, and a PNG for every preview. A test changes the state, or answers a
 * request itself with `on`; every request it took is in `taken`.
 */
export function calibratorServer(templates: TemplateSummary[] = []) {
  const fake = fakeApi();
  let writes = 0;
  const server = {
    taken: fake.taken,
    templates,
    disk: new Map<string, Stored>(),
    preparation: { ...READY, config_revision: "r1" } as Omit<Preparation, "template">,
    positioned: [] as PositionedListing[],
    puts: [] as Put[],
    jobs: [] as Record<string, unknown>[],
    /** Answers a PUT instead of the disk; return undefined to fall through. */
    onPut: null as PutOverride | null,
    /** Each request as `METHOD /decoded/path`, in arrival order. */
    log: () => fake.taken.map((t) => `${t.method} ${decodeURIComponent(t.path)}`),
    /** The previews asked for at `scale`, by their JSON bodies. */
    previews: (scale: "editor" | "full") =>
      fake.taken
        .filter((t) => t.path.endsWith("/preview") && t.query.get("scale") === scale)
        .map((t) => t.body as Record<string, unknown>),
    on: (...route: Parameters<typeof fake.on>) => {
      fake.on(...route);
      return server;
    },
  };
  const read = (name: string) => {
    const stored = server.disk.get(name);
    if (!stored) return Response.json({ detail: "no template.yaml" }, { status: 404 });
    return Response.json(stored.config, {
      headers: { ETag: `"${stored.revision}"`, "Last-Modified": MODIFIED_AT },
    });
  };
  const write = async (name: string, ifMatch: string | null, body: Put["body"]) => {
    server.puts.push({ name, ifMatch, body });
    const override = await server.onPut?.(name);
    if (override) return override;
    const stored = server.disk.get(name);
    if (!stored || ifMatch?.replace(/"/g, "") !== stored.revision)
      return Response.json({ detail: "stale" }, { status: 412 });
    const revision = `${name}-w${++writes}`;
    server.disk.set(name, { config: body.config, revision });
    return Response.json(body.config, { headers: { ETag: `"${revision}"` } });
  };
  fake
    .on("GET", "/api/templates", () => server.templates)
    .on("GET", "/api/templates/{name}/config", ({ params }) => read(params.name ?? ""))
    .on("PUT", "/api/templates/{name}/config", ({ params, headers, body }) =>
      write(params.name ?? "", headers.get("If-Match"), body as Put["body"]),
    )
    .on("POST", "/api/templates/{name}/rename", () => ({
      name: "renamed-tee",
      updated: [],
      unresolved: [],
    }))
    .on("GET", "/api/templates/{name}/colour-report", () => [])
    .on("GET", "/api/templates/{name}/positioned-listings", () => server.positioned)
    .on("POST", "/api/templates/{name}/preview", () => new Response(new Blob(["png"])))
    .on("GET", "/api/designs", () => [])
    .on("GET", "/api/templates/{name}/preparation", ({ params }) => ({
      ...server.preparation,
      template: params.name,
    }))
    .on("GET", "/api/templates/{name}/mask-history", () => ({
      checksum: "mask",
      undo_count: 0,
      strokes: [],
    }))
    .on("GET", "/api/marigold/runtime", () => RUNTIME)
    .on("GET", "/api/preparation/jobs", () => [])
    .on("GET", "/api/preparation/readiness", () =>
      Object.fromEntries(
        server.templates
          .filter((t) => t.renderer === "marigold")
          .map((t) => [t.name, server.preparation.maps]),
      ),
    )
    .on("POST", "/api/preparation/jobs", ({ body }) => {
      const request = body as Record<string, unknown>;
      server.jobs.push(request);
      const job = preparationJob({ config_revision: String(request.config_revision) });
      return Response.json(job, { status: 202 });
    })
    .on("DELETE", "/api/preparation/jobs/{identity}", () => preparationJob({ phase: "cancelled" }));
  return server;
}
