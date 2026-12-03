import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomListing, CustomQuestion } from "../../../api/customListings";
import * as calibrator from "../../../api/calibrator";
import * as samplesApi from "../../../api/samples";
import type { Sample, SamplesPage } from "../../../api/samples";
import { must } from "../../../test/helpers";
import type { TemplateSummary } from "../../../types";
import { SamplesPanel } from "./SamplesPanel";

const PHOTO: CustomQuestion = {
  id: "photo",
  type: "photo",
  label: "Upload a clear photo of your pet's face",
  required: true,
  max_length: null,
  options: [],
  fills: "subject",
};
const NAME: CustomQuestion = {
  id: "name",
  type: "text",
  label: "Name on the shirt",
  required: false,
  max_length: 12,
  options: [],
  fills: "name",
};
const SHAPE: CustomQuestion = {
  id: "shape",
  type: "choice",
  label: "Badge shape",
  required: true,
  max_length: null,
  options: ["Round", "Oval"],
  fills: "shape",
};

const custom = (questions: CustomQuestion[] = [PHOTO, NAME]): CustomListing => ({
  brief: "A woodcut of the {subject}.",
  style_reference: null,
  messages: {},
  questions,
  proofs: [{ model: "nano-banana-2.1" }, { model: "gpt-image-2" }],
  proof_mockup: { template: "folded", position: null },
});

const AT = "2026-12-03T09:00:00Z";
const proof = (id: string, model: string, warning: string | null = null) => ({
  id,
  model,
  made_at: AT,
  verdict: "ok",
  warning,
  role: "candidate" as const,
});
const sample = (id: string, label: string, over: Partial<Sample> = {}): Sample => ({
  id,
  label,
  answers: { photo: "photo.jpg", name: label.toUpperCase() },
  proofs: [proof("v1", "nano-banana-2.1"), proof("v2", "gpt-image-2")],
  run: "samples-western-pet-tee-1",
  saved_at: AT,
  ...over,
});

function pageOf(samples: Sample[], over: Partial<SamplesPage> = {}): SamplesPage {
  return { samples, run: null, session: null, max_spend: "0.60", ...over };
}

/** The proof mockup's template, `folded`, with a photo in each of `colours`. */
function folded(colours: string[]): TemplateSummary {
  return {
    name: "folded",
    kind: "colour-matrix",
    colours,
    photos: colours.map((colour) => ({ colour, file: `mockup-templates/folded/${colour}.png` })),
    has_config: true,
    labels: [],
    status: "calibrated",
    status_reason: null,
    width: 1000,
    height: 1000,
    renderer: "photo-warp",
  } as unknown as TemplateSummary;
}

function renderPanel(
  page: SamplesPage,
  questions?: CustomQuestion[],
  colours: string[] = ["ivory"],
) {
  vi.spyOn(samplesApi, "listSamples").mockResolvedValue(page);
  const view = render(
    <SamplesPanel listing="western-pet-tee" custom={custom(questions)} colours={colours} />,
  );
  return {
    ...view,
    rerenderWith: (next: CustomQuestion[]) =>
      view.rerender(
        <SamplesPanel listing="western-pet-tee" custom={custom(next)} colours={["ivory"]} />,
      ),
  };
}

beforeEach(() => {
  vi.spyOn(window, "open").mockReturnValue(null);
  vi.spyOn(calibrator, "listTemplates").mockResolvedValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the sample form", () => {
  it("asks each current question as the buyer would answer it", async () => {
    const { rerenderWith } = renderPanel(pageOf([]), [PHOTO, NAME]);
    fireEvent.click(await screen.findByRole("button", { name: "Add sample" }));

    const form = screen.getByRole("dialog", { name: "Add sample" });
    expect(within(form).getByRole("button", { name: /Drop a photo here/ })).toBeInTheDocument();
    expect(within(form).getByLabelText(/Name on the shirt/)).toHaveAttribute("maxlength", "12");

    rerenderWith([PHOTO, NAME, SHAPE]);
    const shape = within(form).getByLabelText(/Badge shape/);
    expect(
      within(shape)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose…", "Round", "Oval"]);
  });

  it("keeps Save sample disabled until every required question is answered", async () => {
    const save = vi
      .spyOn(samplesApi, "saveSample")
      .mockResolvedValue(pageOf([sample("s1", "Sample 1", { proofs: [] })]));
    renderPanel(pageOf([]), [PHOTO, NAME, SHAPE]);
    fireEvent.click(await screen.findByRole("button", { name: "Add sample" }));
    const form = screen.getByRole("dialog", { name: "Add sample" });
    const button = within(form).getByRole("button", { name: "Save sample" });

    expect(button).toBeDisabled();
    expect(within(form).getByText("Answer the required questions first")).toBeInTheDocument();
    const file = new File(["x"], "pet.jpg", { type: "image/jpeg" });
    fireEvent.change(within(form).getByLabelText(/Photo for/), { target: { files: [file] } });
    expect(button).toBeDisabled();
    fireEvent.change(within(form).getByLabelText(/Badge shape/), { target: { value: "Oval" } });
    expect(button).toBeEnabled();

    fireEvent.click(button);
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith("western-pet-tee", {
        id: null,
        label: "Sample 1",
        answers: { shape: "Oval" },
        photo: file,
      }),
    );
    expect(await screen.findByText("Not run")).toBeInTheDocument();
  });

  it("takes a photo dropped on the empty photo field, and ignores a file that isn't one", async () => {
    renderPanel(pageOf([]), [PHOTO, NAME]);
    fireEvent.click(await screen.findByRole("button", { name: "Add sample" }));
    const form = screen.getByRole("dialog", { name: "Add sample" });
    const drop = within(form).getByRole("button", { name: /Drop a photo here/ });

    const text = new File(["x"], "notes.txt", { type: "text/plain" });
    fireEvent.drop(drop, { dataTransfer: { files: [text] } });
    expect(within(form).queryByRole("img", { name: "Sample photo" })).toBeNull();

    const photo = new File(["x"], "pet.png", { type: "image/png" });
    fireEvent.dragOver(drop, { dataTransfer: { files: [photo] } });
    fireEvent.drop(drop, { dataTransfer: { files: [photo] } });
    expect(await within(form).findByRole("img", { name: "Sample photo" })).toBeInTheDocument();
  });

  it("edits a sample's inputs, keeping its photo", async () => {
    const save = vi.spyOn(samplesApi, "saveSample").mockResolvedValue(pageOf([]));
    renderPanel(pageOf([sample("s1", "Golden")]));
    fireEvent.click(await screen.findByRole("button", { name: "Edit inputs" }));

    const form = screen.getByRole("dialog", { name: "Edit sample" });
    expect(within(form).getByRole("button", { name: "Save sample" })).toBeEnabled();
    fireEvent.change(within(form).getByLabelText(/Name on the shirt/), {
      target: { value: "WAFFLES" },
    });
    fireEvent.click(within(form).getByRole("button", { name: "Save sample" }));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith("western-pet-tee", {
        id: "s1",
        label: "Golden",
        answers: { name: "WAFFLES" },
        photo: null,
      }),
    );
  });
});

describe("the strip", () => {
  it("marks a sample not yet generated and one with a failed check", async () => {
    renderPanel(
      pageOf([
        sample("s1", "Frenchie", { proofs: [], run: null }),
        sample("s2", "Calico", {
          proofs: [proof("v1", "nano-banana-2.1", "Stray letters in the corner")],
        }),
        sample("s3", "Golden"),
      ]),
    );
    const strip = await screen.findByRole("listbox", { name: "Samples" });
    const options = within(strip).getAllByRole("option");
    const frenchie = must(options[0]);
    const calico = must(options[1]);
    const golden = must(options[2]);

    expect(within(frenchie).getByText("Not run")).toBeInTheDocument();
    expect(within(calico).getByLabelText("A proof failed a check")).toBeInTheDocument();
    expect(within(golden).queryByText("Not run")).not.toBeInTheDocument();
    expect(within(golden).queryByLabelText("A proof failed a check")).not.toBeInTheDocument();
    expect(within(strip).getByRole("button", { name: "Add sample" })).toBeInTheDocument();

    fireEvent.click(calico);
    expect(calico).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Stray letters in the corner")).toBeInTheDocument();
  });
});

describe("the selected sample", () => {
  it("shows its inputs first, then each proof as design beside mockup", async () => {
    renderPanel(pageOf([sample("s1", "Golden")]));

    const answer = await screen.findByText("GOLDEN");
    const design = screen.getByRole("button", { name: "Open GPT Image 2 design" });
    const mockup = screen.getByRole("button", { name: "Open GPT Image 2 mockup" });
    expect(answer.compareDocumentPosition(design) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(design.compareDocumentPosition(mockup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mockup.querySelector("img")).toHaveAttribute(
      "src",
      expect.stringContaining("design=listings%2Fwestern-pet-tee%2Fsamples%2Fs1%2Fproofs%2Fv2.png"),
    );
  });

  it("opens the lightbox over every sample's proofs, design then mockup", async () => {
    renderPanel(pageOf([sample("s1", "Frenchie, no name"), sample("s2", "Golden")]));

    fireEvent.click(await screen.findByRole("button", { name: "Open GPT Image 2 mockup" }));

    const box = screen.getByRole("dialog");
    expect(
      within(box).getByText("Frenchie, no name · GPT Image 2 · mockup on Ivory"),
    ).toBeVisible();
    expect(within(box).getByText("4 / 8")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(within(box).getByText("Golden · Nano Banana 2.1 · design")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(within(box).getByText("Golden · Nano Banana 2.1 · mockup on Ivory")).toBeInTheDocument();
  });
});

describe("the mockup colour", () => {
  it("is the first listing colour the proof mockup's template has a photo for", async () => {
    vi.spyOn(calibrator, "listTemplates").mockResolvedValue([
      folded(["comfort-colors-ivory", "comfort-colors-moss"]),
    ]);
    renderPanel(pageOf([sample("s1", "Golden")]), undefined, ["black", "blue-jean", "moss"]);

    const mockup = await screen.findByRole("button", { name: "Open GPT Image 2 mockup" });
    await waitFor(() =>
      expect(mockup.querySelector("img")).toHaveAttribute(
        "src",
        expect.stringContaining("colour=moss"),
      ),
    );
    fireEvent.click(mockup);
    expect(screen.getByText("Golden · GPT Image 2 · mockup on Moss")).toBeInTheDocument();
  });

  it("falls back to the first colour when the template has none of them", async () => {
    vi.spyOn(calibrator, "listTemplates").mockResolvedValue([folded(["crimson"])]);
    renderPanel(pageOf([sample("s1", "Golden")]), undefined, ["blue-jean", "moss"]);

    fireEvent.click(await screen.findByRole("button", { name: "Open GPT Image 2 mockup" }));
    expect(screen.getByText("Golden · GPT Image 2 · mockup on Blue Jean")).toBeInTheDocument();
  });
});

describe("the run bar", () => {
  it("Generate starts a run with the cap and shows the proofs being made", async () => {
    const generate = vi.spyOn(samplesApi, "generateSamples").mockResolvedValue(
      pageOf([sample("s1", "Golden"), sample("s2", "Calico")], {
        run: {
          id: "samples-western-pet-tee-2",
          listing: "western-pet-tee",
          job: "samples",
          notes: "",
          state: "queued",
          queued_at: AT,
          started_at: null,
          ended_at: null,
          thread_id: null,
          link: null,
          versions: [],
          log: [],
          summary: null,
          spend: null,
          error: null,
        },
      }),
    );
    renderPanel(pageOf([sample("s1", "Golden"), sample("s2", "Calico")]));
    const cap = await screen.findByLabelText("Spending cap for this run");
    expect(cap).toHaveValue("0.60");
    fireEvent.change(cap, { target: { value: "0.45" } });

    fireEvent.click(screen.getByRole("button", { name: "Generate" }));

    await waitFor(() => expect(generate).toHaveBeenCalledWith("western-pet-tee", "0.45"));
    expect(await screen.findByText("2 × 2 proofs")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generating…" })).toBeDisabled();
  });

  it("Agent session links the last run's thread", async () => {
    renderPanel(
      pageOf([sample("s1", "Golden")], {
        session: {
          id: "samples-western-pet-tee-1",
          listing: "western-pet-tee",
          job: "samples",
          notes: "",
          state: "finished",
          queued_at: AT,
          started_at: AT,
          ended_at: AT,
          thread_id: "t",
          link: "https://app.t3.codes/threads/t",
          versions: [],
          log: [],
          summary: null,
          spend: null,
          error: null,
        },
      }),
    );

    const link = await screen.findByRole("link", { name: /Agent session/ });
    expect(link).toHaveAttribute("href", "https://app.t3.codes/threads/t");
    expect(link.getAttribute("title")).toMatch(/^Last run /);
  });

  it("Agent session links the working run's thread once the app has found it", async () => {
    const working = {
      id: "samples-western-pet-tee-2",
      listing: "western-pet-tee",
      job: "samples" as const,
      notes: "",
      state: "running" as const,
      queued_at: AT,
      started_at: AT,
      ended_at: null,
      thread_id: null,
      link: null,
      versions: [],
      log: [],
      summary: null,
      spend: null,
      error: null,
    };
    const older = { ...working, id: "samples-western-pet-tee-1", state: "finished" as const };
    const session = { ...older, thread_id: "old", link: "https://app.t3.codes/threads/old" };
    const list = vi
      .spyOn(samplesApi, "listSamples")
      .mockResolvedValueOnce(pageOf([sample("s1", "Golden")], { run: working, session }))
      .mockResolvedValue(
        pageOf([sample("s1", "Golden")], {
          run: { ...working, thread_id: "t2", link: "https://app.t3.codes/threads/t2" },
          session,
        }),
      );
    render(<SamplesPanel listing="western-pet-tee" custom={custom()} colours={["ivory"]} />);

    expect(await screen.findByText("1 × 2 proofs")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Agent session/ })).not.toBeInTheDocument();

    const link = await screen.findByRole("link", { name: /Agent session/ }, { timeout: 4000 });
    expect(link).toHaveAttribute("href", "https://app.t3.codes/threads/t2");
    expect(list.mock.calls.length).toBeGreaterThan(1);
  });
});

describe("removing a sample", () => {
  const media = [
    { template: "flat-lay-01", colour: "black", sample: { id: "s1", proof: "v2" } },
    { template: "flat-lay-01", colour: "ivory", sample: { id: "s2", proof: "v1" } },
  ];

  function renderWithGallery() {
    vi.spyOn(samplesApi, "listSamples").mockResolvedValue(
      pageOf([sample("s1", "Golden"), sample("s2", "Calico")]),
    );
    return vi.spyOn(samplesApi, "removeSample").mockResolvedValue(pageOf([sample("s2", "Calico")]));
  }

  it("warns which listing images print it before removing it", async () => {
    const remove = renderWithGallery();
    render(
      <SamplesPanel
        listing="western-pet-tee"
        custom={custom()}
        colours={["ivory"]}
        media={media}
      />,
    );

    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));

    const dialog = screen.getByRole("dialog", { name: "Remove Golden?" });
    expect(dialog).toHaveTextContent("1 listing image prints its proof: flat-lay-01 · black.");
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove sample" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("western-pet-tee", "s1"));
  });

  it("removes one no listing image prints at once", async () => {
    const remove = renderWithGallery();
    render(<SamplesPanel listing="western-pet-tee" custom={custom()} colours={["ivory"]} />);

    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));

    await waitFor(() => expect(remove).toHaveBeenCalledWith("western-pet-tee", "s1"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
