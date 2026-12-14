import { expect, it, vi } from "vitest";
import { ApiError } from "../../api/client";
import type { Field, Layer } from "../../layers/core/types";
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
