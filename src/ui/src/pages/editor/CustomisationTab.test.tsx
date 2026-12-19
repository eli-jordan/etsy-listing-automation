import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactNode, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCalibrator } from "../../test/calibrator";
import { fakeApi, refusal } from "../../test/api";
import type { CustomListing, CustomQuestion } from "../../api/customListings";
import type { Sample } from "../../api/samples";
import { must } from "../../test/helpers";
import { listingDetail } from "../../test/listings";
import { onPhone } from "../../test/touch";
import type { ListingDetail, TemplateSummary } from "../../types";
import { CustomisationTab } from "./CustomisationTab";

// The picker has its own tests (MockupPicker.test.tsx); here only what the tab passes and saves.
vi.mock("../../mockups/MockupPicker", () => ({
  MockupPicker: (props: {
    colours: string[];
    design: string;
    value: unknown;
    onChange: (c: unknown) => void;
  }) => (
    <div data-testid="picker" data-colours={props.colours.join(",")} data-design={props.design}>
      <button type="button" onClick={() => props.onChange({ template: "porch", position: null })}>
        Use porch
      </button>
    </div>
  ),
}));

const PHOTO: CustomQuestion = {
  id: "q1",
  type: "photo",
  label: "Upload a clear photo of your pet's face",
  required: true,
  max_length: null,
  options: [],
  fills: "subject",
};
const NAME: CustomQuestion = {
  id: "q2",
  type: "text",
  label: "Name on the shirt",
  required: false,
  max_length: 12,
  options: [],
  fills: "name",
};

function custom(over: Partial<CustomListing> = {}): CustomListing {
  return {
    brief: "A woodcut badge of the {subject}.",
    style_reference: "./style-reference.png",
    messages: {},
    questions: [PHOTO, NAME],
    proofs: [{ model: "nano-banana-2.1" }, { model: "gpt-image-2" }],
    proof_mockup: null,
    ...over,
  };
}

/** The tab inside a parent that keeps the listing, as the editor's autosave does. */
function renderTab(
  over: Partial<CustomListing> = {},
  name = "western-pet-tee",
  samples?: (custom: CustomListing, onSamples: (samples: readonly Sample[]) => void) => ReactNode,
  colors = ["ivory", "black"],
) {
  const saves: CustomListing[] = [];
  function Harness() {
    const [detail, setDetail] = useState<ListingDetail>(
      listingDetail({ name, kind: "custom", colors, custom: custom(over) }),
    );
    return (
      <CustomisationTab
        detail={detail}
        onUpdate={(patch) => {
          saves.push(patch.custom as CustomListing);
          setDetail((d) => ({ ...d, ...patch }));
        }}
        onFlush={vi.fn()}
        samples={samples ?? (() => null)}
      />
    );
  }
  render(<Harness />);
  return {
    last: (): CustomListing => must(saves[saves.length - 1]),
    saves: (): number => saves.length,
  };
}

beforeEach(() => {
  fakeCalibrator().listTemplates.mockResolvedValue([]);
  fakeApi().on("GET", "/api/proof-models", () => [
    { id: "nano-banana-2.1", cost: "0.03" },
    { id: "gpt-image-2", cost: "0.05" },
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const questions = () => screen.getByRole("region", { name: "Buyer questions" });

const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

/** Opens a new question, with `type` picked when given, and fills its text and variable. */
function addQuestion(text: string, fills: string, type?: "Text" | "Choice") {
  click("Add question");
  if (type !== undefined) fireEvent.click(screen.getByRole("radio", { name: type }));
  change("Question the buyer sees", text);
  change("Fills", fills);
}
const proofs = () => screen.getByRole("region", { name: "Proofs per order" });
const mockup = () => screen.getByRole("region", { name: "Proof mockup" });
const FOLDED = { proof_mockup: { template: "folded", position: null } };

describe("Buyer questions", () => {
  it("lists each question's type, text, required, limit and variable", () => {
    renderTab();
    const rows = within(questions()).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Photo upload · Required · fills {subject}");
    expect(rows[1]).toHaveTextContent("Text · up to 12 · Optional · fills {name}");
    expect(questions()).toHaveTextContent("2 of 5 · Etsy allows one photo upload");
  });

  it("adds a text question with its limit and variable", () => {
    const { last } = renderTab({ questions: [PHOTO] });
    addQuestion("Name on the shirt", "name", "Text");
    change("Max characters", "12");
    click("Save question");

    expect(last().questions[1]).toEqual({
      id: expect.stringMatching(/^q/),
      type: "text",
      label: "Name on the shirt",
      required: false,
      max_length: 12,
      options: [],
      fills: "name",
    });
  });

  it("adds a choice question, dropping blank options", () => {
    const { last } = renderTab({ questions: [PHOTO] });
    addQuestion("Background", "background", "Choice");
    change("Option 1", "Sunset");
    click("+ Add option");
    change("Option 3", "Desert");
    fireEvent.click(screen.getByRole("checkbox", { name: "Required" }));
    click("Save question");

    expect(last().questions[1]).toMatchObject({
      type: "choice",
      required: true,
      max_length: null,
      options: ["Sunset", "Desert"],
      fills: "background",
    });
  });

  it("adds a photo question when the listing has none, and only one", () => {
    const { last } = renderTab({ questions: [NAME] });
    click("Add question");
    expect(screen.getByRole("radio", { name: "Photo upload" })).toBeChecked();
    change("Question the buyer sees", "Your pet's photo");
    change("Fills", "subject");
    click("Save question");
    expect(last().questions[1]).toMatchObject({ type: "photo", max_length: null, options: [] });

    click("Add question");
    expect(screen.getByRole("radio", { name: "Photo upload" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "Text" })).toBeChecked();
  });

  it("keeps Photo upload open when editing the photo question itself", () => {
    renderTab();
    fireEvent.click(screen.getByRole("button", { name: /Upload a clear photo/ }));
    expect(screen.getByRole("radio", { name: "Photo upload" })).toBeEnabled();
    expect(screen.getByLabelText("Question the buyer sees")).toHaveValue(PHOTO.label);
  });

  it("never gives a new question the id of one removed, whose sample answers remain", () => {
    const { last } = renderTab();
    click("Remove question 2");
    addQuestion("Pet's name", "name");
    click("Save question");

    expect(last().questions.map((q) => q.id)).not.toContain("q2");
  });

  it("edits a row, clearing the limit a choice cannot have", () => {
    const { last } = renderTab();
    click(/Name on the shirt/);
    fireEvent.click(screen.getByRole("radio", { name: "Choice" }));
    change("Option 1", "BISCUIT");
    click("Save question");
    expect(last().questions[1]).toMatchObject({ id: "q2", type: "choice", max_length: null });
  });

  it("refuses a variable another question already fills", () => {
    renderTab();
    addQuestion("Nickname", "name");
    expect(screen.getByRole("button", { name: "Save question" })).toBeDisabled();
    expect(screen.getByText("Another question fills {name}")).toBeInTheDocument();
  });

  it("stops at five questions", () => {
    const five = [PHOTO, ...[2, 3, 4, 5].map((n) => ({ ...NAME, id: `q${n}`, fills: `v${n}` }))];
    renderTab({ questions: five });
    expect(screen.getByRole("button", { name: "Add question" })).toBeDisabled();
    expect(questions()).toHaveTextContent("5 of 5");
  });

  it("deletes a question with its bin", () => {
    const { last } = renderTab();
    fireEvent.click(screen.getByRole("button", { name: "Remove question 1" }));
    expect(last().questions).toEqual([NAME]);
  });
});

describe("Style reference", () => {
  it("shows the reference with Replace and Remove, and Remove clears it", () => {
    const { last } = renderTab();
    const img = screen.getByRole("img", { name: "Style reference" });
    expect(img.getAttribute("src")).toContain("/api/files/style-references/western-pet-tee/");
    expect(screen.getByText("style-reference.png")).toBeInTheDocument();
    expect(screen.getByText(/No lettering in the image/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Replace" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(last().style_reference).toBeNull();
    expect(screen.getByText("Drop an image here or click to upload")).toBeInTheDocument();
  });

  it("uploads a dropped image and saves its ref", async () => {
    const server = fakeApi().on("PUT", "/api/listings/{name}/style-reference", () => ({
      ref: "./style-reference.jpg",
    }));
    const { last } = renderTab({ style_reference: null });
    const file = new File(["x"], "badge.jpg", { type: "image/jpeg" });
    fireEvent.drop(screen.getByRole("button", { name: /Drop an image here/ }), {
      dataTransfer: { files: [file] },
    });
    await waitFor(() => expect(last().style_reference).toBe("./style-reference.jpg"));
    expect(server.sent("PUT", "/api/listings/western-pet-tee/style-reference")).toHaveLength(1);
    expect(await screen.findByText("style-reference.jpg")).toBeInTheDocument();
  });

  it("replaces the reference with an image dropped on it", async () => {
    const server = fakeApi().on("PUT", "/api/listings/{name}/style-reference", () => ({
      ref: "./style-reference.png",
    }));
    renderTab();
    const file = new File(["x"], "new.png", { type: "image/png" });
    fireEvent.drop(screen.getByRole("img", { name: "Style reference" }), {
      dataTransfer: { files: [file], types: ["Files"] },
    });
    await waitFor(() =>
      expect(server.sent("PUT", "/api/listings/western-pet-tee/style-reference")).toHaveLength(1),
    );
  });

  it("says why a drop didn't upload", () => {
    const server = fakeApi();
    renderTab({ style_reference: null });
    const zone = screen.getByRole("button", { name: /Drop an image here/ });

    fireEvent.drop(zone, { dataTransfer: { files: [], types: ["text/uri-list"] } });
    expect(screen.getByRole("alert")).toHaveTextContent("That drop had no image file");

    fireEvent.drop(zone, {
      dataTransfer: { files: [new File(["x"], "a.gif", { type: "image/gif" })], types: ["Files"] },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("a.gif isn't a PNG or JPG.");
    expect(server.sent("PUT", "/api/listings/western-pet-tee/style-reference")).toEqual([]);
  });

  it("says why an upload was refused", async () => {
    fakeApi().on("PUT", "/api/listings/{name}/style-reference", () =>
      refusal(422, "a style reference must be a PNG or JPEG"),
    );
    renderTab();
    const input = screen.getByLabelText("Upload a style reference", { selector: "input" });
    fireEvent.change(input, { target: { files: [new File(["x"], "a.gif")] } });
    expect(await screen.findByRole("alert")).toHaveTextContent("must be a PNG or JPEG");
  });

  it("waits for a name before it can upload", () => {
    renderTab({ style_reference: null }, "");
    expect(screen.getByRole("button", { name: /Drop an image here/ })).toBeDisabled();
    expect(screen.getByText("Name the listing to upload a reference.")).toBeInTheDocument();
  });

  it("saves the brief as it is typed", () => {
    const { last } = renderTab();
    change("Style brief", "Bold {name}");
    expect(last().brief).toBe("Bold {name}");
  });

  it("grows the brief with its text on a phone", () => {
    renderTab();
    expect(screen.getByLabelText("Style brief")).toHaveClass("phone:[field-sizing:content]");
  });
});

describe("Proofs per order", () => {
  it("shows each proof's model, why and cost, and the cost per order", async () => {
    renderTab();
    expect(
      await within(proofs()).findByText("Follows the style reference closely"),
    ).toBeInTheDocument();
    expect(within(proofs()).getByLabelText("Model for proof 2")).toHaveValue("gpt-image-2");
    expect(proofs()).toHaveTextContent("$0.05");
    expect(proofs()).toHaveTextContent("2 proofs to pick from · about $0.08 per order");
  });

  it("adds a proof with Add proof, up to four", async () => {
    const { last } = renderTab({ proofs: [{ model: "gpt-image-2" }] });
    const add = await within(proofs()).findByRole("button", { name: "Add proof" });
    fireEvent.click(add);
    expect(last().proofs).toEqual([{ model: "gpt-image-2" }, { model: "nano-banana-2.1" }]);
    fireEvent.click(add);
    fireEvent.click(add);
    expect(last().proofs).toHaveLength(4);
    expect(add).toBeDisabled();
    expect(proofs()).toHaveTextContent("4 proofs to pick from");
  });

  it("deletes a proof, but never the last", async () => {
    const { last } = renderTab();
    await within(proofs()).findByText("Follows the style reference closely");
    fireEvent.click(screen.getByRole("button", { name: "Remove proof 1" }));
    expect(last().proofs).toEqual([{ model: "gpt-image-2" }]);
    expect(screen.getByRole("button", { name: "Remove proof 1" })).toBeDisabled();
    expect(proofs()).toHaveTextContent("1 proof to pick from · about $0.05 per order");
  });

  it("changes a proof's model", async () => {
    const { last } = renderTab();
    const select = await within(proofs()).findByLabelText("Model for proof 1");
    fireEvent.change(select, { target: { value: "gpt-image-2" } });
    expect(last().proofs).toEqual([{ model: "gpt-image-2" }, { model: "gpt-image-2" }]);
  });
});

it("says when the proof models couldn't be loaded", async () => {
  fakeApi().on("GET", "/api/proof-models", () => refusal(500, "the price list is unreadable"));
  renderTab();
  expect(await within(proofs()).findByRole("alert")).toHaveTextContent(
    "the price list is unreadable",
  );
});

describe("Proof mockup", () => {
  /** The listing's proof mockup with the picker dialog opened on it. */
  function openPicker() {
    const tab = renderTab(FOLDED);
    fireEvent.click(within(mockup()).getByRole("button", { name: "Change mockup…" }));
    return { ...tab, dialog: screen.getByRole("dialog", { name: "Proof mockup" }) };
  }

  describe.each([
    ["on a desktop", null],
    ["on a phone held upright", false],
    ["on a phone held on its side", true],
  ])("%s", (_layout, sideways) => {
    beforeEach(() => {
      if (sideways !== null) onPhone({ sideways });
    });

    it("is one row: the template on the reference and its position, the picker closed", () => {
      renderTab(FOLDED);
      expect(within(mockup()).getByText("folded")).toBeInTheDocument();
      expect(within(mockup()).getByRole("img", { name: "folded mockup" })).toHaveAttribute(
        "src",
        "/api/mockup-preview?design=listings%2Fwestern-pet-tee%2Fstyle-reference.png&template=folded&colour=ivory&scale=tile",
      );
      expect(mockup()).toHaveTextContent("default position");
      expect(screen.queryByTestId("picker")).toBeNull();
    });

    it("asks for a mockup when the listing has none yet", () => {
      renderTab();
      expect(within(mockup()).getByText("No proof mockup yet.")).toBeInTheDocument();
      fireEvent.click(within(mockup()).getByRole("button", { name: "Choose a mockup…" }));
      expect(screen.getByRole("dialog", { name: "Proof mockup" })).toBeInTheDocument();
    });
  });

  it("opens the picker in a wide dialog on the listing's colours, and saves on Use this mockup", () => {
    const { last, saves, dialog } = openPicker();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    const picker = within(dialog).getByTestId("picker");
    expect(picker.dataset.colours).toBe("ivory,black");
    expect(picker.dataset.design).toBe("listings/western-pet-tee/style-reference.png");
    const use = within(dialog).getByRole("button", { name: "Use this mockup" });

    fireEvent.click(within(dialog).getByRole("button", { name: "Use porch" }));
    expect(saves()).toBe(0);
    fireEvent.click(use);

    expect(last().proof_mockup).toEqual({ template: "porch", position: null });
    expect(within(mockup()).getByText("porch")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes without saving when Use this mockup changes nothing", () => {
    const { saves } = openPicker();
    const use = screen.getByRole("button", { name: "Use this mockup" });
    expect(use).toBeEnabled();
    fireEvent.click(use);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(saves()).toBe(0);
  });

  it("can't use a mockup before one is picked", () => {
    renderTab();
    fireEvent.click(within(mockup()).getByRole("button", { name: "Choose a mockup…" }));
    expect(screen.getByRole("button", { name: "Use this mockup" })).toBeDisabled();
  });

  it("leaves the proof mockup as it was on Cancel", () => {
    const { saves, dialog } = openPicker();
    fireEvent.click(within(dialog).getByRole("button", { name: "Use porch" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(saves()).toBe(0);
    expect(within(mockup()).getByText("folded")).toBeInTheDocument();
  });

  it("says when the position was adjusted", () => {
    renderTab({
      proof_mockup: {
        template: "folded",
        position: {
          bounding_box: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
          ],
        },
      },
    });
    expect(mockup()).toHaveTextContent("position adjusted");
  });

  it("asks for a reference before it can preview", () => {
    renderTab({ style_reference: null });
    expect(within(mockup()).queryByRole("button")).toBeNull();
    expect(
      screen.getByText(/Upload a style reference or add a sample to preview/),
    ).toBeInTheDocument();
  });

  it("previews the first sample's first proof once the samples report one", async () => {
    renderTab(FOLDED, "western-pet-tee", (_c, onSamples) => (
      <Reports onSamples={onSamples} samples={SECOND_HAS_PROOFS} />
    ));

    const img = within(mockup()).getByRole("img", { name: "folded mockup" });
    await waitFor(() =>
      expect(img).toHaveAttribute(
        "src",
        "/api/mockup-preview?design=listings%2Fwestern-pet-tee%2Fsamples%2Fs2%2Fproofs%2Fv3.png&template=folded&colour=ivory&scale=tile&v=2026-12-04T10%3A00%3A00Z",
      ),
    );
    expect(mockup()).toHaveTextContent("Shown on Goldie's proof");
  });

  it("previews the style reference while no sample has a proof", async () => {
    renderTab(FOLDED, "western-pet-tee", (_c, onSamples) => (
      <Reports onSamples={onSamples} samples={NONE_MADE} />
    ));
    await waitFor(() => expect(mockup()).toHaveTextContent("Shown on the style reference"));
  });
});

const SECOND_HAS_PROOFS = [sample("s1", "Pug", []), sample("s2", "Goldie", ["v3", "v4"])];
const NONE_MADE = [sample("s1", "Pug", [])];

function sample(id: string, label: string, proofs: string[]): Sample {
  return {
    id,
    label,
    answers: {},
    saved_at: "2026-12-04T09:00:00Z",
    proofs: proofs.map((proof) => ({
      id: proof,
      made_at: "2026-12-04T10:00:00Z",
      model: "nano-banana-2.1",
      role: "candidate",
    })),
  };
}

/** A samples panel that reports `samples` once, as SamplesPanel does when they load. */
function Reports({
  samples,
  onSamples,
}: {
  samples: Sample[];
  onSamples: (samples: readonly Sample[]) => void;
}) {
  useEffect(() => onSamples(samples), [samples, onSamples]);
  return null;
}

describe("a style reference upload", () => {
  it("keeps the brief typed while it uploaded", async () => {
    const answers: ((ref: string) => void)[] = [];
    fakeApi().on(
      "PUT",
      "/api/listings/{name}/style-reference",
      () => new Promise((resolve) => void answers.push((ref) => resolve({ ref }))),
    );
    const { last } = renderTab({ style_reference: null });
    const file = new File(["x"], "ref.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Upload a style reference"), {
      target: { files: [file] },
    });
    change("Style brief", "A woodcut.");

    await waitFor(() => expect(answers).toHaveLength(1));
    must(answers[0])("./style-reference.png");

    await waitFor(() => expect(last().style_reference).toBe("./style-reference.png"));
    expect(last().brief).toBe("A woodcut.");
  });
});

describe("Samples dock", () => {
  it("hands the samples panel the whole dock and the current questions", () => {
    renderTab({}, "western-pet-tee", (current) => (
      <p>{`panel asks ${current.questions.map((q) => q.fills).join(", ")}`}</p>
    ));
    const dock = screen.getByRole("complementary", { name: "Samples" });
    expect(dock).toHaveTextContent("panel asks subject, name");
    expect(within(dock).queryByRole("heading")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remove question 2" }));
    expect(dock).toHaveTextContent("panel asks subject");
    expect(dock).not.toHaveTextContent("name");
  });
});

/** On a phone (interactions, *Phone*): Inputs, Outputs, then Samples, with the proof mockup's
 * picker in a full-screen sheet. */
describe.each([
  ["upright", false],
  ["on its side", true],
])("on a phone held %s", (_held, sideways) => {
  beforeEach(() => onPhone({ sideways }));

  it("shows the mockup in the first listing colour the template has a photo for, as samples are", async () => {
    fakeCalibrator().listTemplates.mockResolvedValue([
      {
        name: "folded",
        kind: "colour-matrix",
        photos: [{ colour: "comfort-colors-ivory", file: "mockup-templates/folded/ivory.png" }],
      } as unknown as TemplateSummary,
    ]);
    renderTab(FOLDED, "western-pet-tee", undefined, ["black", "ivory"]);

    const img = within(mockup()).getByRole("img", { name: "folded mockup" });
    await waitFor(() =>
      expect(img).toHaveAttribute("src", expect.stringContaining("colour=ivory")),
    );
  });

  it("opens the picker in a full-screen sheet, and saves the template picked there", () => {
    const { last } = renderTab(FOLDED);

    fireEvent.click(within(mockup()).getByRole("button", { name: "Change mockup…" }));
    const sheet = screen.getByRole("dialog", { name: "Proof mockup" });
    expect(sheet).toHaveClass("phone-screen");
    fireEvent.click(within(sheet).getByRole("button", { name: "Use porch" }));
    expect(last().proof_mockup).toEqual({ template: "porch", position: null });
    expect(within(mockup()).getByText("porch")).toBeInTheDocument();

    fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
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
