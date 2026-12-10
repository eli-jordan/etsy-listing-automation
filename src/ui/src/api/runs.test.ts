import { describe, expect, it } from "vitest";
import { latestRun, startRun } from "./runs";
import { fakeApi, refusal } from "../test/api";

describe("startRun", () => {
  it("answers the new run's id", async () => {
    const server = fakeApi().on("POST", "/api/runs", () => ({ id: "run-2" }));
    const body = { kind: "plan", scope: "workspace", publish: false } as const;

    await expect(startRun(body)).resolves.toBe("run-2");
    expect(server.taken[0]?.body).toEqual(body);
  });

  it("answers the run already holding the listings, to follow instead", async () => {
    fakeApi().on("POST", "/api/runs", () =>
      Response.json({ detail: "busy", active_run: "run-1" }, { status: 409 }),
    );

    await expect(startRun({ kind: "plan", scope: "workspace", publish: false })).resolves.toBe(
      "run-1",
    );
  });

  it("throws any other refusal", async () => {
    fakeApi().on("POST", "/api/runs", () => refusal(409, "Nothing to deploy."));

    await expect(startRun({ kind: "plan", scope: "workspace", publish: false })).rejects.toThrow(
      "Nothing to deploy.",
    );
  });
});

describe("latestRun", () => {
  it("asks for the scope's runs and answers the newest, or null", async () => {
    const server = fakeApi().on("GET", "/api/runs", ({ query }) =>
      query.get("scope") === "batch" ? [{ id: "run-3" }, { id: "run-2" }] : [],
    );

    await expect(latestRun({ scope: "batch", batch: "b1" })).resolves.toEqual({ id: "run-3" });
    await expect(latestRun({ listing: "tee" })).resolves.toBeNull();
    expect(server.taken.map((t) => t.query.toString())).toEqual([
      "scope=batch&batch=b1",
      "listing=tee",
    ]);
  });
});
