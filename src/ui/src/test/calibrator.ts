import { type Mock, vi } from "vitest";
import type { PositionedListing } from "../api/calibrator";
import type { MapReadiness, PositionReadiness, PreparationJob, Runtime } from "../api/preparation";
import type { ColourReportRow, DesignSummary, TemplateSummary } from "../types";
import { type FakeApi, fakeApi, refusal } from "./api";

type Answer<T> = Promise<T | Response>;

export interface FakeCalibrator {
  /** `GET /api/templates`: none unless a test gives some. */
  listTemplates: Mock<() => Answer<TemplateSummary[]>>;
  /** `GET /api/designs`: the calibrator's test designs. */
  listDesigns: Mock<() => Answer<DesignSummary[]>>;
  /** `GET /api/templates/{name}/colour-report`. */
  getColourReport: Mock<(name: string) => Answer<ColourReportRow[]>>;
  /** `GET /api/templates/{name}/positioned-listings`. */
  getPositionedListings: Mock<(name: string) => Answer<PositionedListing[]>>;
  /** `GET /api/templates/{name}/swatch?colour=`: the swatch's hex; none by default (a 404). */
  getTemplateSwatch: Mock<(name: string, colour: string) => Answer<string>>;
  /** `GET /api/marigold/runtime`; unanswered (a 404) unless a test gives one. */
  getRuntime: Mock<() => Answer<Runtime>>;
  /** `GET /api/preparation/jobs`. */
  listPreparationJobs: Mock<() => Answer<PreparationJob[]>>;
  /** `GET /api/preparation/readiness`: no Marigold templates unless a test gives some. */
  getMapReadiness: Mock<() => Answer<Record<string, MapReadiness>>>;
  /** `GET /api/templates/{name}/coverage`: ready unless a test says otherwise. */
  getPositionReadiness: Mock<(name: string) => Answer<PositionReadiness>>;
  /** `POST /api/templates/{name}/coverage`: the job queued, `null` for none. */
  queueCoverage: Mock<(name: string) => Answer<PreparationJob | null>>;
}

let made: { server: FakeApi; calibrator: FakeCalibrator } | null = null;

/**
 * The calibrator's and preparation's read routes on the test's fake server, each answered by
 * a handle a test changes or reads. One per test: every call in a test answers with the same
 * handles.
 */
export function fakeCalibrator(): FakeCalibrator {
  const server = fakeApi();
  if (made?.server === server) return made.calibrator;
  const calibrator: FakeCalibrator = {
    listTemplates: vi.fn(async () => []),
    listDesigns: vi.fn(async () => []),
    getColourReport: vi.fn(async () => []),
    getPositionedListings: vi.fn(async () => []),
    getTemplateSwatch: vi.fn(async (name, colour) =>
      refusal(404, `no ${colour} swatch on ${name}`),
    ),
    getRuntime: vi.fn(async () => refusal(404, "no runtime given")),
    listPreparationJobs: vi.fn(async () => []),
    getMapReadiness: vi.fn(async () => ({})),
    getPositionReadiness: vi.fn(async () => ({ ready: true, preparing: false })),
    queueCoverage: vi.fn(async () => null),
  };
  server
    .on("GET", "/api/templates", () => calibrator.listTemplates())
    .on("GET", "/api/designs", () => calibrator.listDesigns())
    .on("GET", "/api/marigold/runtime", () => calibrator.getRuntime())
    .on("GET", "/api/preparation/jobs", () => calibrator.listPreparationJobs())
    .on("GET", "/api/preparation/readiness", () => calibrator.getMapReadiness())
    .on("GET", "/api/templates/{name}/coverage", ({ params }) =>
      calibrator.getPositionReadiness(params.name ?? ""),
    )
    .on("POST", "/api/templates/{name}/coverage", ({ params }) =>
      calibrator.queueCoverage(params.name ?? ""),
    )
    .on("GET", "/api/templates/{name}/colour-report", ({ params }) =>
      calibrator.getColourReport(params.name ?? ""),
    )
    .on("GET", "/api/templates/{name}/positioned-listings", ({ params }) =>
      calibrator.getPositionedListings(params.name ?? ""),
    )
    .on("GET", "/api/templates/{name}/swatch", async ({ params, query }) => {
      const hex = await calibrator.getTemplateSwatch(params.name ?? "", query.get("colour") ?? "");
      return hex instanceof Response ? hex : { hex };
    })
    .on("GET", "/api/templates/{name}/swatches", async ({ params, query }) => {
      const colours = (query.get("colours") ?? "").split(",").filter(Boolean);
      const pairs = await Promise.all(
        colours.map(async (colour) => {
          const hex = await calibrator.getTemplateSwatch(params.name ?? "", colour);
          return typeof hex === "string" ? ([colour, hex] as const) : null;
        }),
      );
      return Object.fromEntries(pairs.filter((pair) => pair !== null));
    });
  made = { server, calibrator };
  return calibrator;
}
