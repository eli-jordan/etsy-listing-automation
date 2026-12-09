import { describe, expect, it } from "vitest";
import {
  createListingTemplate,
  getListingTemplateDraft,
  listingTemplateMediaThumbnailUrl,
} from "./listingTemplates";
import { fakeApi, refusal } from "../test/api";

describe("listing templates api", () => {
  it("asks for a draft by its one source", async () => {
    const { taken } = fakeApi().on("GET", "/api/listing-templates/draft", () => ({ media: [] }));

    await getListingTemplateDraft({ kind: "listing", name: "take-a-hike" });
    await getListingTemplateDraft({ kind: "listing-template", name: "tee" });

    expect(taken.map((request) => Object.fromEntries(request.query))).toEqual([
      { from_listing: "take-a-hike" },
      { from_template: "tee" },
    ]);
  });

  it("passes on the server's sentence when a draft cannot be made", async () => {
    fakeApi().on("GET", "/api/listing-templates/draft", () =>
      refusal(422, "./shots/gone.png cannot be copied"),
    );
    await expect(getListingTemplateDraft({ kind: "listing", name: "x" })).rejects.toThrow(
      "./shots/gone.png cannot be copied",
    );
  });

  it("passes on the server's sentence for a refused name", async () => {
    fakeApi().on("POST", "/api/listing-templates", () =>
      refusal(409, "a listing template already exists named 'tee'"),
    );
    await expect(createListingTemplate("tee", { kind: "listing", name: "x" })).rejects.toThrow(
      "a listing template already exists named 'tee'",
    );
  });

  it("resolves a create the server declined to write, with its issues", async () => {
    const result = { saved: false, issues: [], field_errors: {}, template: null };
    const { taken } = fakeApi().on("POST", "/api/listing-templates", () => result);

    await expect(
      createListingTemplate("tee", { kind: "listing-template", name: "hike" }),
    ).resolves.toEqual(result);
    expect(taken[0]?.body).toEqual({ name: "tee", from_template: "hike" });
  });

  it("escapes a file path a segment at a time", () => {
    expect(listingTemplateMediaThumbnailUrl("my tee", "assets/a b.png")).toBe(
      "/api/listing-templates/my%20tee/media-files/assets/a%20b.png/thumbnail",
    );
  });
});
