import { type Mock, vi } from "vitest";
import type { PositionedListing } from "../api/calibrator";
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
}

let made: { server: FakeApi; calibrator: FakeCalibrator } | null = null;

/**
 * The calibrator's read routes on the test's fake server, each answered by a handle a test
 * changes or reads. One per test: every call in a test answers with the same handles.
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
  };
  server
    .on("GET", "/api/templates", () => calibrator.listTemplates())
    .on("GET", "/api/designs", () => calibrator.listDesigns())
    .on("GET", "/api/templates/{name}/colour-report", ({ params }) =>
      calibrator.getColourReport(params.name ?? ""),
    )
    .on("GET", "/api/templates/{name}/positioned-listings", ({ params }) =>
      calibrator.getPositionedListings(params.name ?? ""),
    )
    .on("GET", "/api/templates/{name}/swatch", async ({ params, query }) => {
      const hex = await calibrator.getTemplateSwatch(params.name ?? "", query.get("colour") ?? "");
      return hex instanceof Response ? hex : { hex };
    });
  made = { server, calibrator };
  return calibrator;
}
