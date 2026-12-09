import { expect, it } from "vitest";
import { fakeApi } from "../test/api";
import { READY, SINGLE } from "../test/marigold";
import { getTemplateConfig } from "./calibrator";
import { getMaskHistory, getPreparation } from "./preparation";

it("bypasses previously cached calibration documents and mutable preparation state", async () => {
  const headers = { ETag: '"current"', "Last-Modified": "Wed, 17 Sep 2026 18:30:00 GMT" };
  const maskHistory = { checksum: "mask", undo_count: 0, strokes: [] };
  const { taken } = fakeApi()
    .on("GET", "/api/templates/{name}/config", () => Response.json(SINGLE, { headers }))
    .on("GET", "/api/templates/{name}/preparation", () => READY)
    .otherwise(() => maskHistory);
  const name = "tee";
  // openapi-fetch's generated paths are relative in production. Its transport
  // hook receives the Request before it reaches the browser's HTTP cache.
  await getTemplateConfig(name);
  await getPreparation(name);
  await getMaskHistory(name, null);
  await getMaskHistory(name, "front");
  expect(taken).toHaveLength(4);
  expect(taken.every((request) => request.cache === "no-store")).toBe(true);
});
