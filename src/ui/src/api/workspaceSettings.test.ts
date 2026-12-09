import { expect, it } from "vitest";
import { getModelCatalogs, saveSettings } from "./workspaceSettings";
import { fakeApi, refusal } from "../test/api";

const MODELS = "/api/admin/settings/models";
const SETTINGS = "/api/admin/settings";

it("reads cached model lists or explicitly refreshes them without a settings patch", async () => {
  const server = fakeApi().on("GET", MODELS, () => ({ providers: {}, cache_seconds: 1800 }));
  await getModelCatalogs();
  await getModelCatalogs(true);
  expect(server.taken.map(({ method, query }) => [method, query.get("refresh")])).toEqual([
    ["GET", "false"],
    ["GET", "true"],
  ]);

  server.on("GET", MODELS, () => refusal(500, "boom"));
  await expect(getModelCatalogs()).rejects.toThrow("Saved choices are kept");
});

it("sends the file revision and changed keys and tells save refusals apart", async () => {
  const server = fakeApi().on("PATCH", SETTINGS, () => ({ revision: "s2" }));
  await expect(saveSettings("s1", { concurrency: 2 })).resolves.toEqual({
    kind: "saved",
    settings: { revision: "s2" },
  });
  expect(server.taken[0]?.headers.get("if-match")).toBe("s1");
  expect(server.taken[0]?.body).toEqual({ concurrency: 2 });

  server.on("PATCH", SETTINGS, () => refusal(412, "changed"));
  await expect(saveSettings("s1", {})).resolves.toEqual({ kind: "stale", message: "changed" });

  server.on("PATCH", SETTINGS, () =>
    Response.json({ detail: "bad", field_errors: { concurrency: "1–8" } }, { status: 422 }),
  );
  await expect(saveSettings("s1", {})).resolves.toEqual({
    kind: "refused",
    message: "bad",
    fieldErrors: { concurrency: "1–8" },
  });

  server.on("PATCH", SETTINGS, () => refusal(500, "settings.yaml could not be written"));
  await expect(saveSettings("s1", {})).rejects.toThrow("settings.yaml could not be written");
});
