import { describe, expect, it } from "vitest";
import type { Sample } from "../../api/samples";
import type { MediaEntry } from "../../types";
import {
  chooseSample,
  defaultSample,
  imagesUsing,
  missingChoice,
  parseChoice,
  sampleSignatures,
} from "./gallerySamples";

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

describe("chooseSample", () => {
  it("replaces the chosen entry's sample and leaves the rest", () => {
    expect(chooseSample(MEDIA, 2, { id: "s2", proof: "v1" })).toEqual({
      media: [MEDIA[0], MEDIA[1], { ...(MEDIA[2] as object), sample: { id: "s2", proof: "v1" } }],
    });
  });

  it("changes nothing for the same choice or a file", () => {
    expect(chooseSample(MEDIA, 0, { id: "s1", proof: "v2" })).toBeNull();
    expect(chooseSample(MEDIA, 1, { id: "s1", proof: "v2" })).toBeNull();
  });
});

describe("missingChoice", () => {
  const samples = [sample("s1", "Frenchie")];

  it("names a removed sample and a proof made again since", () => {
    expect(missingChoice({ id: "s9", proof: "v1" }, samples)).toBe("s9 was removed");
    expect(missingChoice({ id: "s1", proof: "v3" }, samples)).toBe("Frenchie: proof v3 is gone");
    expect(missingChoice({ id: "s1", proof: "v2" }, samples)).toBeNull();
  });
});

describe("parseChoice", () => {
  it("reads a picker value back", () => {
    expect(parseChoice("s1/v2")).toEqual({ id: "s1", proof: "v2" });
    expect(parseChoice("")).toBeNull();
  });
});

describe("imagesUsing", () => {
  it("lists the gallery images that print a sample", () => {
    expect(imagesUsing(MEDIA, "s1")).toEqual(["flat-lay-01 · black"]);
    expect(imagesUsing(MEDIA, "s2")).toEqual([]);
  });
});

describe("sampleSignatures", () => {
  it("changes with the proof and when it was made", () => {
    const before = sampleSignatures(MEDIA, [sample("s1", "Frenchie")]);
    const after = sampleSignatures(MEDIA, [sample("s1", "Frenchie", [AT, LATER])]);
    expect(before["flat-lay-01/ivory"]).toBe("none");
    expect(before["flat-lay-01/black"]).not.toBe(after["flat-lay-01/black"]);
  });
});
