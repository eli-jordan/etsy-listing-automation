import { describe, expect, it } from "vitest";
import {
  batchRowThumbnailUrl,
  controlBatch,
  patchStaging,
  stageDesigns,
  stageIntoBatch,
  stagingThumbnailUrl,
} from "./batches";
import { ApiError } from "./client";
import { fakeApi, refusal } from "../test/api";
import { stagingRefusal } from "../test/batches";

describe("staging uploads", () => {
  it("posts a new batch's files and an add's files to their own routes", async () => {
    const server = fakeApi().otherwise(() => ({ id: "s1" }));
    const file = new File(["x"], "a.png", { type: "image/png" });

    await expect(stageDesigns("heavyweight-tee", [file])).resolves.toEqual({ id: "s1" });
    await stageIntoBatch("b 1", [file]);

    expect(server.taken.map((t) => [t.method, t.path])).toEqual([
      ["POST", "/api/staging"],
      ["POST", "/api/batches/b%201/staging"],
    ]);
  });

  it("throws a refusal with its remedy, and any other failure with its sentence", async () => {
    const server = fakeApi().on("POST", "/api/staging", () =>
      stagingRefusal("a.zip is a ZIP", "Nothing was uploaded or changed."),
    );
    await expect(stageDesigns("t", [])).rejects.toThrow(
      new ApiError(422, "a.zip is a ZIP", { remedy: "Nothing was uploaded or changed." }),
    );
    await expect(stageDesigns("t", [])).rejects.toMatchObject({
      remedy: "Nothing was uploaded or changed.",
    });

    server.on("POST", "/api/staging", () => refusal(404, "no listing template 't'"));
    await expect(stageDesigns("t", [])).rejects.toMatchObject({
      message: "no listing template 't'",
      remedy: null,
    });
  });
});

it("fills a partial staging edit out to the whole patch", async () => {
  const server = fakeApi().on("PATCH", "/api/staging/{session_id}", () => ({ id: "s1" }));

  await patchStaging("s1", { remove: ["r1"] });

  expect(server.sent("PATCH", "/api/staging/s1").map((t) => t.body)).toEqual([
    { names: {}, remove: ["r1"], label: null },
  ]);
});

it("posts each batch control to its own route", async () => {
  const server = fakeApi().otherwise(() => ({ id: "b1" }));

  await controlBatch("b1", "cancel");
  await controlBatch("b1", "resume");
  await controlBatch("b1", "retry");

  expect(server.taken.map((t) => t.path)).toEqual([
    "/api/batches/b1/cancel",
    "/api/batches/b1/resume",
    "/api/batches/b1/retry",
  ]);
});

it("escapes a row's thumbnail url", () => {
  expect(stagingThumbnailUrl("s 1", "r/2")).toBe("/api/staging/s%201/rows/r%2F2/thumbnail");
  expect(batchRowThumbnailUrl("b 1", "r/2")).toBe("/api/batches/b%201/rows/r%2F2/thumbnail");
});
