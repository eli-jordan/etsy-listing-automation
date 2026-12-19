import { describe, expect, it } from "vitest";
import type { MediaEntry } from "../../../types";
import { addKey, addedTemplate, imageIndex } from "./imageAddress";

describe("an add screen's key", () => {
  it("names the template it adds from, and no gallery image", () => {
    const media: MediaEntry[] = [{ id: "tee-black", template: "tee", colour: "black" }];
    const key = addKey("tee");

    expect(addedTemplate(key)).toBe("tee");
    expect(imageIndex(media, key)).toBeNull();
  });

  it("is told apart from an image's key", () => {
    expect(addedTemplate("tee-black")).toBeNull();
    expect(addedTemplate("@2")).toBeNull();
    expect(addedTemplate(undefined)).toBeNull();
  });
});
