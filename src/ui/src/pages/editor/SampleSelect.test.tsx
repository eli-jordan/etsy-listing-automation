import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Sample } from "../../api/samples";
import { SampleSelect } from "./SampleSelect";

const AT = "2026-12-01T10:00:00Z";
const sample = (id: string, label: string, proofs: number, preferred?: string): Sample =>
  ({
    id,
    label,
    preferred,
    answers: {},
    proofs: Array.from({ length: proofs }, (_, i) => ({
      id: `v${i + 1}`,
      model: "gpt-image-2",
      made_at: AT,
    })),
    saved_at: AT,
  }) as Sample;
const SAMPLES = [sample("s1", "Frenchie", 2, "v2"), sample("s2", "Golden", 1)];

describe("the Sample select", () => {
  it("offers each sample's preferred proof alone and picks it", () => {
    const onChoose = vi.fn();
    render(
      <SampleSelect choice={{ id: "s2", proof: "v1" }} samples={SAMPLES} onChoose={onChoose} />,
    );

    const select = screen.getByRole("combobox");
    expect(select).toHaveValue("s2/v1");
    expect(screen.getAllByRole("option").map((o) => o.getAttribute("value"))).toEqual([
      "s1/v2",
      "s2/v1",
    ]);
    fireEvent.change(select, { target: { value: "s1/v2" } });

    expect(onChoose).toHaveBeenCalledWith({ id: "s1", proof: "v2" });
  });

  it("says why a mockup prints nothing", () => {
    const { rerender } = render(
      <SampleSelect choice={{ id: "s9", proof: "v1" }} samples={SAMPLES} onChoose={vi.fn()} />,
    );
    expect(screen.getByRole("option", { name: "s9 was removed" })).toBeDisabled();

    rerender(
      <SampleSelect choice={{ id: "s1", proof: "v1" }} samples={SAMPLES} onChoose={vi.fn()} />,
    );
    expect(
      screen.getByRole("option", { name: "Frenchie: proof v1 isn't preferred" }),
    ).toBeDisabled();

    rerender(<SampleSelect choice={null} samples={SAMPLES} onChoose={vi.fn()} />);
    expect(screen.getByRole("option", { name: "Choose a sample" })).toBeDisabled();

    rerender(<SampleSelect choice={null} samples={[]} onChoose={vi.fn()} />);
    expect(screen.getByRole("combobox")).toBeDisabled();
  });
});
