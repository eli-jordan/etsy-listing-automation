import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomListing, CustomQuestion } from "../../../api/customListings";
import * as samplesApi from "../../../api/samples";
import { fakeSamples } from "../../../test/samples";
import type { Sample, SamplesPage } from "../../../api/samples";
import { onPhone } from "../../../test/touch";
import { SamplesPanel } from "./SamplesPanel";

/** Samples on a phone (interactions, *Phone*): Add sample and Edit inputs open the form as a
 * full-screen sheet over the panel. */

const NAME: CustomQuestion = {
  id: "name",
  type: "text",
  label: "Name on the shirt",
  required: true,
  max_length: 12,
  options: [],
  fills: "name",
};

const CUSTOM: CustomListing = {
  brief: "A woodcut of the {subject}.",
  style_reference: null,
  messages: {},
  questions: [NAME],
  proofs: [{ model: "nano-banana-2.1" }],
  proof_mockup: { template: "folded", position: null },
};

const GOLDEN: Sample = {
  id: "s1",
  label: "Golden",
  answers: { name: "BISCUIT" },
  proofs: [],
  run: null,
  saved_at: "2026-12-03T09:00:00Z",
};

const pageOf = (samples: Sample[]): SamplesPage => ({
  samples,
  run: null,
  thread: null,
  max_spend: "0.60",
});

function renderPanel(page: SamplesPage) {
  fakeSamples().listSamples.mockResolvedValue(page);
  render(<SamplesPanel listing="western-pet-tee" custom={CUSTOM} colours={["ivory"]} />);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([
  ["upright", false],
  ["on its side", true],
])("on a phone held %s", (_held, sideways) => {
  beforeEach(() => onPhone({ sideways }));

  it("adds a sample in a full-screen sheet, the panel kept behind it", async () => {
    const save = vi.spyOn(samplesApi, "saveSample").mockResolvedValue(pageOf([GOLDEN]));
    renderPanel(pageOf([]));

    fireEvent.click(await screen.findByRole("button", { name: "Add sample" }));

    const sheet = screen.getByRole("dialog", { name: "Add sample" });
    expect(sheet).toHaveClass("phone-screen");
    expect(within(sheet).queryByRole("button", { name: "Done" })).toBeNull();
    expect(screen.getByRole("listbox", { name: "Samples" })).toBeInTheDocument();
    fireEvent.change(within(sheet).getByLabelText(/Name on the shirt/), {
      target: { value: "BISCUIT" },
    });
    fireEvent.click(within(sheet).getByRole("button", { name: "Save sample" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenCalledWith("western-pet-tee", {
      id: null,
      label: "Sample 1",
      answers: { name: "BISCUIT" },
      photo: null,
    });
  });

  it("edits a sample's inputs in the sheet, which Cancel closes", async () => {
    renderPanel(pageOf([GOLDEN]));

    fireEvent.click(await screen.findByRole("button", { name: "Edit inputs" }));

    const sheet = screen.getByRole("dialog", { name: "Edit sample" });
    expect(sheet).toHaveClass("phone-screen");
    expect(within(sheet).getByLabelText(/Name on the shirt/)).toHaveValue("BISCUIT");
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
