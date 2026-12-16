import { expect, it, vi } from "vitest";
import { getLayers, type LayerFile } from "../../api/layers";
import { getListing } from "../../api/listings";
import type { Field, Layer } from "../../layers/core/types";
import { LayerEditor } from "../../layers/editor/store";
import { fakeApi, refusal } from "../../test/api";
import { listingDetail } from "../../test/listings";
import { ImageDocument } from "./imageDocument";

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
  const onSaved = vi.fn();
  const editor = new LayerEditor(
    new ImageDocument("shirt", "current", { layers: [layer], version: "v1" }, fields, onSaved),
  );
  return { editor, server, onSaved };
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
  const { editor, server, onSaved } = interruptedRename();
  await editor.renameField("tagline", "Gift line");
  expect((await editor.flush()).written).toBe(false);
  onSaved.mockClear();
  await editor.takeTheirs();
  expect(onSaved).toHaveBeenCalledOnce();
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

/** The `shirt` listing's `current` image, opened over a server holding it, a second image and
 * the fields. */
function opened() {
  const files: Record<string, LayerFile> = {
    current: { layers: [layer], version: "v1" },
    second: { layers: [layer], version: "v1" },
  };
  const server = fakeApi()
    .on("GET", "/api/listings/{name}", () => detail)
    .on("GET", "/api/listings/{name}/layers/{entry}", ({ params }) => files[params.entry ?? ""])
    .on("PUT", "/api/listings/{name}/layers/{entry}", ({ params, body }) => {
      const { layers, version } = body as LayerFile;
      if (version !== files[params.entry ?? ""]?.version) return refusal(412, "Changed elsewhere");
      const written = { layers, version: `${version}+` };
      files[params.entry ?? ""] = written;
      return written;
    })
    .on("PATCH", "/api/listings/{name}", ({ body }) => ({ ...detail, ...(body as object) }));
  const writes = () =>
    server.taken
      .filter(({ method }) => method !== "GET")
      .map(({ method, path, body }) => ({ method, path, body }));
  const saved = new ImageDocument("shirt", "current", { layers: [layer], version: "v1" }, fields);
  return { saved, files, writes };
}
const moved = (x: number): Layer => ({ ...layer, x });
const CURRENT = "/api/listings/shirt/layers/current";
const SECOND = "/api/listings/shirt/layers/second";

it("saves over the version it read, then over the version that save answered", async () => {
  const { saved, writes } = opened();
  await saved.save({ layers: [moved(1)], fields, files: {} });
  await saved.save({ layers: [moved(1)], fields, files: {} });
  await saved.save({ layers: [moved(2)], fields, files: {} });
  expect(saved.version).toBe("v1++");
  expect(writes()).toEqual([
    { method: "PUT", path: CURRENT, body: { layers: [moved(1)], version: "v1" } },
    { method: "PUT", path: CURRENT, body: { layers: [moved(2)], version: "v1+" } },
  ]);
});

it("refuses to save over a change made elsewhere until it is accepted", async () => {
  const { saved, files } = opened();
  files.current = { layers: [moved(9)], version: "v9" };
  const mine = { layers: [moved(1)], fields, files: {} };
  await expect(saved.save(mine)).rejects.toMatchObject({ status: 412 });
  await expect(saved.save(mine)).rejects.toMatchObject({ status: 412 });
  await saved.rebase();
  await saved.save(mine);
  expect(files.current).toEqual({ layers: [moved(1)], version: "v9+" });
});

it("saves rewritten image files at their read versions before patching fields", async () => {
  const { saved, writes } = opened();
  const read = await saved.readListing();
  expect(Object.keys(read.files)).toEqual(["second"]);
  const rewritten = [{ ...layer, text: "{listing.field.gift}" }];
  await saved.save({
    layers: [layer],
    fields: [{ ...field, name: "gift", label: "Gift" }],
    files: { second: rewritten },
  });
  expect(writes()).toEqual([
    { method: "PUT", path: SECOND, body: { layers: rewritten, version: "v1" } },
    {
      method: "PATCH",
      path: "/api/listings/shirt",
      body: { fields: { gift: { label: "Gift", kind: "text", value: "Hi" } } },
    },
  ]);
});

it("keeps fields unrenamed when a referenced image changed elsewhere", async () => {
  const { saved, files, writes } = opened();
  await saved.readListing();
  files.second = { layers: [layer], version: "v2" };
  await expect(
    saved.save({ layers: [layer], fields: [], files: { second: [moved(1)] } }),
  ).rejects.toMatchObject({ status: 412 });
  expect(writes().some(({ method }) => method === "PATCH")).toBe(false);
});

it("never skips a rewritten image it hasn't read", async () => {
  const { saved } = opened();
  await expect(
    saved.save({ layers: [layer], fields, files: { second: [moved(1)] } }),
  ).rejects.toThrow("second");
});
