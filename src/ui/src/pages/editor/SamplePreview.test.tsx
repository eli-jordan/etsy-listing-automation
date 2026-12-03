import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Sample } from "../../api/samples";
import { must } from "../../test/helpers";
import { NO_PICK, pickedProof, sampleMockupUrl } from "./perOrder";
import { PreviewWith } from "./SamplePreview";

const AT = "2026-12-01T10:00:00Z";

function sample(id: string, label: string, models: string[] = ["nano-banana-2.1", "gpt-image-2"]) {
  return {
    id,
    label,
    answers: {},
    proofs: models.map((model, i) => ({ id: `v${i + 1}`, model, made_at: AT })),
    saved_at: AT,
  } as Sample;
}

const SAMPLES = [sample("s1", "Frenchie"), sample("s2", "Golden, BISCUIT")];

describe("pickedProof", () => {
  it("is the first sample's first proof until something is picked", () => {
    const picked = pickedProof(SAMPLES, NO_PICK);
    expect([picked?.sample.id, picked?.proof?.id]).toEqual(["s1", "v1"]);
  });

  it("is the picked sample's proof by the picked model", () => {
    const picked = pickedProof(SAMPLES, { sample: "s2", model: "gpt-image-2" });
    expect([picked?.sample.id, picked?.proof?.id]).toEqual(["s2", "v2"]);
  });

  it("falls back to the first proof when the sample has none by that model", () => {
    const only = [sample("s1", "Frenchie", ["gpt-image-2"])];
    expect(pickedProof(only, { sample: "s1", model: "nano-banana-2.1" })?.proof?.id).toBe("v1");
  });

  it("has no proof for a sample not generated yet, and nothing with no samples", () => {
    expect(pickedProof([sample("s1", "New", [])], NO_PICK)?.proof).toBeNull();
    expect(pickedProof([], NO_PICK)).toBeNull();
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

describe("PreviewWith", () => {
  function renderRow(samples: Sample[], pick = NO_PICK) {
    const onPick = vi.fn();
    const onAdd = vi.fn();
    render(
      <PreviewWith listing="pet-tee" samples={samples} pick={pick} onPick={onPick} onAdd={onAdd} />,
    );
    return { onPick, onAdd };
  }

  it("picks a sample, keeping the model", () => {
    const { onPick } = renderRow(SAMPLES, { sample: null, model: "gpt-image-2" });
    const group = screen.getByRole("radiogroup", { name: "Sample" });
    expect(within(group).getByRole("radio", { name: "Frenchie" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(within(group).getByRole("radio", { name: "Golden, BISCUIT" }));
    expect(onPick).toHaveBeenCalledWith({ sample: "s2", model: "gpt-image-2" });
  });

  it("switches the proof model of the sample on show", () => {
    const { onPick } = renderRow(SAMPLES, { sample: "s2", model: null });
    const proofs = screen.getByRole("radiogroup", { name: "Proof" });
    expect(within(proofs).getByRole("radio", { name: "Nano Banana 2.1" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(within(proofs).getByRole("radio", { name: "GPT Image 2" }));
    expect(onPick).toHaveBeenCalledWith({ sample: "s2", model: "gpt-image-2" });
  });

  it("offers only Add sample before there are samples, and says what one is", () => {
    const { onAdd } = renderRow([]);
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    expect(screen.getByText(/A sample is a pretend order/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add sample" }));
    expect(onAdd).toHaveBeenCalled();
  });

  it("has no proof switch for a sample with one proof", () => {
    renderRow([sample("s1", "Frenchie", ["gpt-image-2"])]);
    expect(screen.queryByRole("radiogroup", { name: "Proof" })).toBeNull();
  });
});
