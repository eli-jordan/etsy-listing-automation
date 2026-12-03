import { describe, expect, it } from "vitest";
import type { Sample } from "../../api/samples";
import { must } from "../../test/helpers";
import { newestProof, sampleMockupUrl } from "./perOrder";

const AT = "2026-12-01T10:00:00Z";
const LATER = "2026-12-02T09:00:00Z";

function sample(
  id: string,
  label: string,
  models: string[] = ["nano-banana-2.1", "gpt-image-2"],
  madeAt = AT,
) {
  return {
    id,
    label,
    answers: {},
    proofs: models.map((model, i) => ({ id: `v${i + 1}`, model, made_at: madeAt })),
    saved_at: madeAt,
  } as Sample;
}

const SAMPLES = [sample("s1", "Frenchie"), sample("s2", "Golden, BISCUIT")];

describe("newestProof", () => {
  it("is the newest proof across the samples", () => {
    const shown = newestProof([...SAMPLES, sample("s3", "Calico", ["gpt-image-2"], LATER)]);
    expect([shown?.sample.id, shown?.proof.id]).toEqual(["s3", "v1"]);
  });

  it("is the first sample's first proof on a tie", () => {
    const shown = newestProof(SAMPLES);
    expect([shown?.sample.id, shown?.proof.id]).toEqual(["s1", "v1"]);
  });

  it("skips a sample not generated yet, and is null before any proof", () => {
    const shown = newestProof([sample("s1", "New", []), sample("s2", "Golden")]);
    expect(shown?.sample.id).toBe("s2");
    expect(newestProof([sample("s1", "New", [])])).toBeNull();
    expect(newestProof([])).toBeNull();
  });
});

describe("sampleMockupUrl", () => {
  it("mocks the proof up on the template in the colour, versioned by when it was made", () => {
    const first = must(SAMPLES[0]);
    const url = new URL(
      sampleMockupUrl("pet-tee", first, must(first.proofs[1]), "flat-lay", "black"),
      "https://app.test",
    );
    expect(url.pathname).toBe("/api/mockup-preview");
    expect(url.searchParams.get("design")).toBe("listings/pet-tee/samples/s1/proofs/v2.png");
    expect(url.searchParams.get("template")).toBe("flat-lay");
    expect(url.searchParams.get("colour")).toBe("black");
    expect(url.searchParams.get("scale")).toBe("editor");
    expect(url.searchParams.get("v")).toBe(AT);
  });
});
