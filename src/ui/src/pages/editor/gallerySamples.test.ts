import { describe, expect, it } from "vitest";
import type { Sample } from "../../api/samples";
import type { MediaEntry } from "../../types";
import { defaultSample, imagesUsing, missingChoice, parseChoice } from "./gallerySamples";

const AT = "2026-12-01T10:00:00Z";
const LATER = "2026-12-02T09:00:00Z";

function sample(id: string, label: string, made: string[] = [AT, AT], preferred?: string): Sample {
  return {
    id,
    label,
    preferred,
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
  it("is the newest of the samples' preferred proofs", () => {
    const golden = sample("s2", "Golden", [AT, LATER], "v2");
    expect(defaultSample([sample("s1", "Frenchie"), golden])).toEqual({ id: "s2", proof: "v2" });
  });

  it("never picks a proof that isn't its sample's preferred one", () => {
    const golden = sample("s2", "Golden", [AT, LATER]);
    expect(defaultSample([sample("s1", "Frenchie"), golden])).toEqual({ id: "s1", proof: "v1" });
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

describe("missingChoice", () => {
  const samples = [sample("s1", "Frenchie")];

  it("names a removed sample and a proof made again since", () => {
    expect(missingChoice({ id: "s9", proof: "v1" }, samples)).toBe("s9 was removed");
    expect(missingChoice({ id: "s1", proof: "v3" }, samples)).toBe("Frenchie: proof v3 is gone");
    expect(missingChoice({ id: "s1", proof: "v1" }, samples)).toBeNull();
  });

  it("names a proof that isn't the sample's preferred one", () => {
    expect(missingChoice({ id: "s1", proof: "v2" }, samples)).toBe(
      "Frenchie: proof v2 isn't preferred",
    );
    const preferring = [sample("s1", "Frenchie", [AT, AT], "v2")];
    expect(missingChoice({ id: "s1", proof: "v2" }, preferring)).toBeNull();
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
