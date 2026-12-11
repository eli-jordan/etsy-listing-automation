import { describe, expect, it } from "vitest";
import type { Sample } from "../../api/samples";
import type { MediaEntry } from "../../types";
import { defaultSample, imagesUsing, samplesVersion } from "./gallerySamples";

const AT = "2026-12-01T10:00:00Z";
const LATER = "2026-12-02T09:00:00Z";

function sample(id: string, label: string, made: string[] = [AT, AT]): Sample {
  return {
    id,
    label,
    answers: {},
    proofs: made.map((madeAt, i) => ({ id: `v${i + 1}`, model: "gpt-image-2", made_at: madeAt })),
    saved_at: AT,
  } as Sample;
}

const MEDIA: MediaEntry[] = [
  { template: "flat-lay-01", colour: "black", sample: { id: "s1", proof: "v2" } },
  "./front.jpg",
  { template: "flat-lay-01", colour: "ivory" },
];

describe("defaultSample", () => {
  it("is the newest proof across the samples", () => {
    expect(defaultSample([sample("s1", "Frenchie"), sample("s2", "Golden", [AT, LATER])])).toEqual({
      id: "s2",
      proof: "v2",
    });
  });

  it("is the first proof on a tie", () => {
    expect(defaultSample([sample("s1", "Frenchie"), sample("s2", "Golden")])).toEqual({
      id: "s1",
      proof: "v1",
    });
  });

  it("is null with no proof yet, and while the samples load", () => {
    expect(defaultSample([sample("s1", "Frenchie", [])])).toBeNull();
    expect(defaultSample(null)).toBeNull();
  });
});

describe("imagesUsing", () => {
  it("lists the gallery images that print a sample", () => {
    expect(imagesUsing(MEDIA, "s1")).toEqual(["flat-lay-01 · black"]);
    expect(imagesUsing(MEDIA, "s2")).toEqual([]);
  });
});

describe("samplesVersion", () => {
  it("changes when a sample's proofs are made again", () => {
    const before = samplesVersion([sample("s1", "Frenchie")]);
    const after = samplesVersion([sample("s1", "Frenchie", [AT, LATER])]);
    expect(after).not.toBe(before);
  });
});
