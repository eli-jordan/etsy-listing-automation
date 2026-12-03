import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as calibrator from "../../api/calibrator";
import * as customApi from "../../api/customListings";
import type { CustomListing } from "../../api/customListings";
import { must } from "../../test/helpers";
import { listingDetail } from "../../test/listings";
import { onPhone } from "../../test/touch";
import type { ListingDetail, TemplateSummary } from "../../types";
import { CustomisationTab } from "./CustomisationTab";

vi.mock("../../mockups/MockupPicker", () => ({
  MockupPicker: (props: { onChange: (c: unknown) => void }) => (
    <div data-testid="picker">
      <button type="button" onClick={() => props.onChange({ template: "porch", position: null })}>
        Use porch
      </button>
    </div>
  ),
}));

/**
 * The Customisation tab on a phone (interactions, *Phone*): Inputs, Outputs, then Samples,
 * with the proof mockup as a summary whose picker opens in a full-screen sheet.
 */

function custom(over: Partial<CustomListing> = {}): CustomListing {
  return {
    brief: "A woodcut badge of the {subject}.",
    style_reference: "./style-reference.png",
    messages: {},
    questions: [],
    proofs: [{ model: "nano-banana-2.1" }],
    proof_mockup: { template: "folded", position: null },
    ...over,
  };
}

function renderTab(over: Partial<CustomListing> = {}, colors = ["ivory", "black"]) {
  const saves: CustomListing[] = [];
  function Harness() {
    const [detail, setDetail] = useState<ListingDetail>(
      listingDetail({
        name: "western-pet-tee",
        kind: "custom",
        colors,
        custom: custom(over),
      }),
    );
    return (
      <CustomisationTab
        detail={detail}
        onUpdate={(patch) => {
          saves.push(patch.custom as CustomListing);
          setDetail((d) => ({ ...d, ...patch }));
        }}
        onFlush={vi.fn()}
        samples={() => <p>the samples panel</p>}
      />
    );
  }
  render(<Harness />);
  return { last: (): CustomListing => must(saves[saves.length - 1]) };
}

const mockup = () => screen.getByRole("region", { name: "Proof mockup" });

beforeEach(() => {
  vi.spyOn(calibrator, "listTemplates").mockResolvedValue([]);
  vi.spyOn(customApi, "listProofModels").mockResolvedValue([
    { id: "nano-banana-2.1", label: "Nano Banana 2.1", why: "Follows the style", cost: 0.03 },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([
  ["upright", false],
  ["on its side", true],
])("on a phone held %s", (_held, sideways) => {
  beforeEach(() => onPhone({ sideways }));

  it("shows the proof mockup as a summary of its template on the reference", () => {
    renderTab();

    expect(within(mockup()).getByText("folded")).toBeInTheDocument();
    expect(within(mockup()).getByRole("img", { name: "folded mockup" })).toHaveAttribute(
      "src",
      "/api/mockup-preview?design=listings%2Fwestern-pet-tee%2Fstyle-reference.png&template=folded&colour=ivory",
    );
    expect(screen.queryByTestId("picker")).toBeNull();
  });

  it("shows it in the first listing colour the template has a photo for, as samples are", async () => {
    vi.mocked(calibrator.listTemplates).mockResolvedValue([
      {
        name: "folded",
        kind: "colour-matrix",
        photos: [{ colour: "comfort-colors-ivory", file: "mockup-templates/folded/ivory.png" }],
      } as unknown as TemplateSummary,
    ]);
    renderTab({}, ["black", "ivory"]);

    const img = within(mockup()).getByRole("img", { name: "folded mockup" });
    await waitFor(() =>
      expect(img).toHaveAttribute("src", expect.stringContaining("colour=ivory")),
    );
  });

  it("opens the picker in a full-screen sheet, and saves the template picked there", () => {
    const { last } = renderTab();

    fireEvent.click(within(mockup()).getByRole("button", { name: "Change template or position" }));
    const sheet = screen.getByRole("dialog", { name: "Proof mockup" });
    expect(sheet).toHaveClass("phone-screen");
    fireEvent.click(within(sheet).getByRole("button", { name: "Use porch" }));
    expect(last().proof_mockup).toEqual({ template: "porch", position: null });
    expect(within(mockup()).getByText("porch")).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks for a template when the listing has no proof mockup yet", () => {
    renderTab({ proof_mockup: null });

    expect(within(mockup()).getByText("No proof mockup yet.")).toBeInTheDocument();
    fireEvent.click(within(mockup()).getByRole("button", { name: "Choose a template" }));
    expect(screen.getByRole("dialog", { name: "Proof mockup" })).toBeInTheDocument();
  });

  it("puts Inputs, then Outputs, then the samples", () => {
    renderTab();

    const inputs = screen.getByRole("heading", { name: "Inputs" });
    const outputs = screen.getByRole("heading", { name: "Outputs" });
    const samples = screen.getByRole("complementary", { name: "Samples" });
    expect(inputs.compareDocumentPosition(outputs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      outputs.compareDocumentPosition(samples) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
