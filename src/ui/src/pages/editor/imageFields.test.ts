import { expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import { getLayers, saveLayers, type LayerFile } from "../../api/layers";
import { getListing } from "../../api/listings";
import type { Field, Layer } from "../../layers/core/types";
import { LayerEditor } from "../../layers/editor/store";
import { fakeApi, refusal } from "../../test/api";
import { listingDetail } from "../../test/listings";
import { imageFields } from "./imageFields";

const field: Field = { name: "tagline", label: "Tagline", kind: "text", value: "Hi" };
const fields: Field[] = [field];
const layer: Layer = { id: "text", type: "text", text: "{listing.field.tagline}" };
const detail = listingDetail({
  fields: { tagline: { label: "Tagline", kind: "text", value: "Hi" } },
  media: [
    { id: "current", template: "flat", layers: "./layers/current.yaml" },
    { id: "second", template: "flat", layers: "./layers/second.yaml" },
  ],
});

function interruptedRename() {
  let listing = listingDetail({
    ...detail,
    media: [...detail.media, { id: "third", template: "flat", layers: "./layers/third.yaml" }],
  });
  const files: Record<string, LayerFile> = Object.fromEntries(
    ["current", "second", "third"].map((entry) => [entry, { layers: [layer], version: "v1" }]),
  );
  let interrupted = false;
  const issue = {
    severity: "block" as const,
    tab: "images" as const,
    where: "current",
    message: "Layer text: missing value for listing.field.gift_line",
  };
  const server = fakeApi()
    .on("GET", "/api/listings/{name}", () => listing)
    .on("GET", "/api/listings/{name}/layers/{entry}", ({ params }) => files[params.entry ?? ""])
    .on("PUT", "/api/listings/{name}/layers/{entry}", ({ params, body }) => {
      const entry = params.entry ?? "";
      if (entry === "third" && !interrupted) {
        interrupted = true;
        files.third = { layers: [layer], version: "v2" };
        return refusal(412, "Third image changed elsewhere");
      }
      const write = body as LayerFile;
      if (write.version !== files[entry]?.version) return refusal(412, "Stale version");
      const saved = { layers: write.layers, version: `${write.version}-saved` };
      files[entry] = saved;
      listing = { ...listing, issues: [issue], modified_at: "2026-12-14T12:00:00Z" };
      return saved;
    })
    .on("PATCH", "/api/listings/{name}", ({ body }) => {
      listing = { ...listing, ...(body as object), issues: [] };
      return listing;
    });
  const adopt = vi.fn();
  const editor = new LayerEditor(
    { layers: [layer], version: "v1" },
    {
      load: () => getLayers("shirt", "current"),
      save: (layers, version) => saveLayers("shirt", "current", layers, version),
    },
    undefined,
    undefined,
    { initial: fields, transport: imageFields("shirt", "current", fields, adopt) },
  );
  return { editor, server, adopt, issue };
}

it("keeps a partially saved rename conflicted until fresh versions finish every image and the fields", async () => {
  const { editor, server } = interruptedRename();
  await editor.renameField("tagline", "Gift line");
  expect((await editor.flush()).written).toBe(false);
  expect(editor.snapshot()).toMatchObject({
    status: { kind: "conflict" },
    fields: [{ name: "gift_line" }],
  });
  expect(server.taken.some(({ method }) => method === "PATCH")).toBe(false);
  expect((await getLayers("shirt", "second")).layers[0]).toMatchObject({
    text: "{listing.field.gift_line}",
  });
  expect((await getListing("shirt")).fields).toHaveProperty("tagline");
  await editor.keepMine();
  expect(editor.snapshot().status.kind).toBe("saved");
  for (const entry of ["current", "second", "third"])
    expect((await getLayers("shirt", entry)).layers[0]).toMatchObject({
      text: "{listing.field.gift_line}",
    });
  expect((await getListing("shirt")).fields).toEqual({
    gift_line: { label: "Gift line", kind: "text", value: "Hi" },
  });
  expect(server.sent("PUT", "/api/listings/shirt/layers/second")).toHaveLength(1);
  expect(server.sent("PUT", "/api/listings/shirt/layers/third")[1]?.body).toMatchObject({
    version: "v2",
  });
});

it("Use theirs reloads actual partially persisted references, fields and their blocking issues", async () => {
  const { editor, server, adopt, issue } = interruptedRename();
  await editor.renameField("tagline", "Gift line");
  expect((await editor.flush()).written).toBe(false);
  adopt.mockClear();
  await editor.takeTheirs();
  expect(adopt).toHaveBeenCalledWith(expect.objectContaining({ issues: [issue] }));
  expect(editor.snapshot()).toMatchObject({
    layers: [{ text: "{listing.field.gift_line}" }],
    files: {
      second: [{ text: "{listing.field.gift_line}" }],
      third: [{ text: "{listing.field.tagline}" }],
    },
    fields,
    canUndo: false,
    status: { kind: "saved", note: "Loaded saved files" },
  });
  expect((await editor.flush()).written).toBe(true);
  expect(server.taken.some(({ method }) => method === "PATCH")).toBe(false);
});

it("saves rewritten image files at their read versions before patching fields", async () => {
  const adopt = vi.fn();
  const server = fakeApi()
    .on("GET", "/api/listings/{name}", () => detail)
    .on("GET", "/api/listings/{name}/layers/{entry}", () => ({ layers: [layer], version: "v1" }))
    .on("PUT", "/api/listings/{name}/layers/{entry}", ({ body }) => ({
      ...(body as object),
      version: "v2",
    }))
    .on("PATCH", "/api/listings/{name}", ({ body }) => ({ ...detail, ...(body as object) }));
  const transport = imageFields("shirt", "current", fields, adopt);
  const read = await transport.load();
  expect(Object.keys(read.files)).toEqual(["second"]);
  await transport.save([{ ...field, name: "gift", label: "Gift" }], {
    second: [{ ...layer, text: "{listing.field.gift}" }],
  });
  expect(server.taken.slice(-2).map(({ method, body }) => ({ method, body }))).toEqual([
    {
      method: "PUT",
      body: { layers: [{ ...layer, text: "{listing.field.gift}" }], version: "v1" },
    },
    { method: "PATCH", body: { fields: { gift: { label: "Gift", kind: "text", value: "Hi" } } } },
  ]);
  expect(adopt).toHaveBeenCalledWith(
    expect.objectContaining({ fields: { gift: { label: "Gift", kind: "text", value: "Hi" } } }),
  );
});

it("keeps fields unrenamed when a referenced image changed elsewhere", async () => {
  const server = fakeApi()
    .on("GET", "/api/listings/{name}", () => detail)
    .on("GET", "/api/listings/{name}/layers/{entry}", () => ({ layers: [layer], version: "v1" }))
    .on("PUT", "/api/listings/{name}/layers/{entry}", () => refusal(412, "Changed elsewhere"));
  const transport = imageFields("shirt", "current", fields, vi.fn());
  await transport.load();
  await expect(transport.save([], { second: [{ ...layer, text: "Changed" }] })).rejects.toEqual(
    new ApiError(412, "Changed elsewhere"),
  );
  expect(server.taken.some(({ method }) => method === "PATCH")).toBe(false);
});
