import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CustomListing } from "../../api/customListings";
import type { Sample } from "../../api/samples";
import { ApiError } from "../../api/client";
import * as filesApi from "../../api/files";
import { fakeCalibrator } from "../../test/calibrator";
import { fakeListings, listingDetail } from "../../test/listings";
import type { ListingDetail, MediaFileSummary, TemplateSummary } from "../../types";
import { ImagesTab } from "./ImagesTab";
import { EMPTY_CUSTOM } from "./perOrder";

/** The edit dialog's Polaroid layers, image picker and uploads (interactions, *The edit
 * dialog*, *The image picker*, *Two overlays*, *A broken overlay*). */

const AT = "2026-12-01T10:00:00Z";

function sample(id: string, label: string, photo: string | null, proofs = 1): Sample {
  return {
    id,
    label,
    answers: photo === null ? {} : { pet: photo },
    proofs: Array.from({ length: proofs }, (_, i) => ({
      id: `v${i + 1}`,
      model: "gpt-image-2",
      made_at: AT,
    })),
    saved_at: AT,
  } as Sample;
}

const BEAR = sample("s1", "Bear", "bear.jpg");
const LUNA = sample("s2", "Luna", null);
const SAMPLES = [BEAR, LUNA];

const TEMPLATE: TemplateSummary = {
  name: "flat-lay-01",
  kind: "colour-matrix",
  colours: ["black", "white"],
  photos: [],
  has_config: true,
  labels: [],
  status: "calibrated",
  status_reason: null,
  width: 480,
  height: 576,
};

const SIZE_GUIDE: MediaFileSummary = {
  name: "size-guide.png",
  file: "common-media/size-guide.png",
  ref: "common-media/size-guide.png",
  kind: "image",
};
const BACK: MediaFileSummary = {
  name: "back.png",
  file: "listings/pet-tee/back.png",
  ref: "./back.png",
  kind: "image",
};

const QUESTIONS = [
  { id: "pet", type: "photo", label: "Your pet", fills: "", options: [], required: true },
] as CustomListing["questions"];

function custom(media: ListingDetail["media"]): ListingDetail {
  return listingDetail({
    name: "pet-tee",
    design: {},
    kind: "custom",
    custom: { ...EMPTY_CUSTOM, questions: QUESTIONS },
    media,
  });
}

const mockup = (over: Record<string, unknown> = {}) => ({
  id: "b",
  template: "flat-lay-01",
  colour: "black",
  sample: { id: "s1", proof: "v1" },
  ...over,
});

const polaroid = (image: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  type: "polaroid" as const,
  image,
  corner: "bottom-right" as const,
  caption: "",
  ...over,
});

beforeEach(() => {
  fakeListings().listCommonMedia.mockResolvedValue([SIZE_GUIDE]);
  fakeListings().listListingMediaFiles.mockResolvedValue([BACK]);
  fakeCalibrator().listTemplates.mockResolvedValue([TEMPLATE]);
});

afterEach(() => vi.restoreAllMocks());

async function edit(detail: ListingDetail, samples: Sample[] | null | undefined = SAMPLES) {
  const onUpdate = vi.fn();
  render(<ImagesTab detail={detail} onUpdate={onUpdate} samples={samples} />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit image 1" }));
  const dialog = screen.getByRole("dialog", { name: "Edit image" });
  return { onUpdate, dialog };
}

function addPolaroid(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));
  fireEvent.click(within(dialog).getByRole("menuitem", { name: /Polaroid/ }));
}

const layers = (dialog: HTMLElement) =>
  within(within(dialog).getByRole("listbox", { name: "Layers" }))
    .getAllByRole("option")
    .map((row) => row.textContent);

function save(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
}

async function openPicker(dialog: HTMLElement, label: "Choose…" | "Change…") {
  fireEvent.click(within(dialog).getByRole("button", { name: label }));
  return screen.findByRole("dialog", { name: "Choose the Polaroid's image" });
}

describe("adding a Polaroid", () => {
  it("starts on the sample's photo, in the bottom right, selected", async () => {
    const { onUpdate, dialog } = await edit(custom([mockup()]));
    addPolaroid(dialog);

    expect(layers(dialog)).toEqual(["PolaroidBottom right", "Mockupprints s1 · proof v1"]);
    expect(within(dialog).getByText("Bear's photo")).toBeInTheDocument();
    expect(within(dialog).getByRole("radio", { name: "Bottom right" })).toBeChecked();
    save(dialog);

    expect(onUpdate).toHaveBeenCalledWith({
      media: [mockup({ overlays: [polaroid({ sample_photo: "s1" })] })],
    });
  });

  it.each([
    ["the sample has no photo", custom([mockup({ sample: { id: "s2", proof: "v1" } })]), SAMPLES],
    [
      "a stock listing",
      listingDetail({ media: [{ id: "b", template: "flat-lay-01", colour: "black" }] }),
      undefined,
    ],
  ])("starts with no image when %s, and Save waits for one", async (_, detail, samples) => {
    const { dialog } = await edit(detail, samples);
    addPolaroid(dialog);

    expect(within(dialog).getByText("No image yet")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Choose…" })).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("leaves nothing to save once the added Polaroid is removed again", async () => {
    const { dialog } = await edit(custom([mockup()]));
    addPolaroid(dialog);
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));

    expect(within(dialog).getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("previews the mockup alone while the Polaroid has no image", async () => {
    const { dialog } = await edit(custom([mockup()]), [LUNA]);
    addPolaroid(dialog);
    const preview = within(dialog).getByRole("img", { name: "Preview of image 1" });

    expect(preview.getAttribute("src")).not.toMatch(/polaroid/);
  });

  it("sets the caption and corner", async () => {
    const { onUpdate, dialog } = await edit(custom([mockup()]));
    addPolaroid(dialog);
    fireEvent.change(within(dialog).getByPlaceholderText("No caption"), {
      target: { value: "Bear" },
    });
    fireEvent.click(within(dialog).getByRole("radio", { name: "Top left" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: "Whole" }));
    save(dialog);

    expect(onUpdate).toHaveBeenCalledWith({
      media: [
        mockup({
          overlays: [
            polaroid({ sample_photo: "s1" }, { caption: "Bear", corner: "top-left", fit: "whole" }),
          ],
        }),
      ],
    });
  });
});

describe("two Polaroids", () => {
  const TWO = custom([
    mockup({
      overlays: [
        polaroid({ sample_photo: "s1" }),
        polaroid({ ref: "common-media/size-guide.png" }, { corner: "top-left" }),
      ],
    }),
  ]);

  it("lists them topmost first, and moving one changes the paint order", async () => {
    const { onUpdate, dialog } = await edit(TWO);
    expect(layers(dialog)).toEqual([
      "PolaroidTop left",
      "PolaroidBottom right",
      "Mockupprints s1 · proof v1",
    ]);
    expect(
      within(dialog).getByText("Painted top to bottom: the last one sits on top."),
    ).toBeVisible();
    const moveUp = within(dialog).getAllByRole("button", { name: "Move up" });
    expect(moveUp[0]).toBeDisabled();
    expect(within(dialog).getAllByRole("button", { name: "Move down" })[1]).toBeDisabled();

    fireEvent.click(moveUp[1] as HTMLElement);
    save(dialog);

    expect(onUpdate).toHaveBeenCalledWith({
      media: [
        mockup({
          overlays: [
            polaroid({ ref: "common-media/size-guide.png" }, { corner: "top-left" }),
            polaroid({ sample_photo: "s1" }),
          ],
        }),
      ],
    });
  });

  it("says so when the chosen corner is already used", async () => {
    const { dialog } = await edit(TWO);
    fireEvent.click(within(dialog).getByRole("button", { name: /Top left/ }));
    const hint = "Another overlay is already in this corner; they'll overlap.";
    expect(within(dialog).queryByText(hint)).toBeNull();

    fireEvent.click(within(dialog).getByRole("radio", { name: "Bottom right" }));

    expect(within(dialog).getByText(hint)).toBeInTheDocument();
  });

  it("removes the selected one and selects the Mockup", async () => {
    const { onUpdate, dialog } = await edit(TWO);
    fireEvent.click(within(dialog).getByRole("button", { name: /Top left/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));

    expect(layers(dialog)).toEqual(["PolaroidBottom right", "Mockupprints s1 · proof v1"]);
    expect(within(dialog).getByRole("radiogroup", { name: "Sample" })).toBeInTheDocument();
    save(dialog);
    expect(onUpdate).toHaveBeenCalledWith({
      media: [mockup({ overlays: [polaroid({ sample_photo: "s1" })] })],
    });
  });
});

describe("the image picker", () => {
  const tabs = (picker: HTMLElement) =>
    within(picker)
      .getAllByRole("tab")
      .map((tab) => tab.textContent);

  it("offers samples' photos and proofs on a custom listing, opening on photos", async () => {
    const { dialog } = await edit(custom([mockup()]));
    addPolaroid(dialog);
    const picker = await openPicker(dialog, "Change…");

    expect(tabs(picker)).toEqual(["Sample photos", "Sample proofs", "Media library", "Upload new"]);
    expect(within(picker).getByRole("tab", { name: "Sample photos" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(within(picker).getByRole("button", { name: /Bear/ })).toBeInTheDocument();
    expect(within(picker).queryByRole("button", { name: /Luna/ })).toBeNull();
  });

  it("offers only the library and Upload new on a stock listing", async () => {
    const { dialog } = await edit(
      listingDetail({ media: [{ id: "b", template: "flat-lay-01", colour: "black" }] }),
      undefined,
    );
    addPolaroid(dialog);
    const picker = await openPicker(dialog, "Choose…");

    expect(tabs(picker)).toEqual(["Media library", "Upload new"]);
    expect(
      within(picker).getByText("Sample photos and proofs are only on custom listings."),
    ).toBeInTheDocument();
    expect(await within(picker).findByRole("button", { name: /size-guide/ })).toBeInTheDocument();
  });

  it("names the samples with no proofs yet under Sample proofs", async () => {
    const { dialog } = await edit(custom([mockup()]), [BEAR, sample("s3", "Tank", "t.jpg", 0)]);
    addPolaroid(dialog);
    const picker = await openPicker(dialog, "Change…");
    fireEvent.click(within(picker).getByRole("tab", { name: "Sample proofs" }));

    expect(within(picker).getByText("Tank has no proofs yet.")).toBeInTheDocument();
  });

  it.each([
    ["Sample proofs", /Bear · Proof 1/, { sample_proof: { id: "s1", proof: "v1" } }, "whole"],
    ["Media library", /back/, { ref: "./back.png" }, "fill"],
    ["Media library", /size-guide/, { ref: "common-media/size-guide.png" }, "fill"],
  ])("picking from %s sets the image and Fit", async (tab, choice, image, fit) => {
    const { onUpdate, dialog } = await edit(custom([mockup()]));
    addPolaroid(dialog);
    const picker = await openPicker(dialog, "Change…");
    fireEvent.click(within(picker).getByRole("tab", { name: tab }));
    fireEvent.click(await within(picker).findByRole("button", { name: choice }));
    fireEvent.click(within(picker).getByRole("button", { name: "Use this image" }));
    save(dialog);

    expect(onUpdate).toHaveBeenCalledWith({
      media: [mockup({ overlays: [polaroid(image, { fit })] })],
    });
  });
});

describe("uploading a new image", () => {
  const uploaded = (name: string): MediaFileSummary => ({
    name,
    file: `common-media/${name}`,
    ref: `common-media/${name}`,
    kind: "image",
  });

  const clash = new ApiError(409, "common-media/ already has an image named bear.png.", {
    suggestion: "bear-2.png",
    usedBy: 3,
  });

  /** Upload new with `bear.png`, the server answering each upload `(name, overwrite)`. */
  async function upload(answer: (name: string, overwrite: boolean) => MediaFileSummary) {
    const sent = vi
      .spyOn(filesApi, "uploadCommonMedia")
      .mockImplementation(async (_, name, overwrite = false) => answer(name, overwrite));
    const { onUpdate, dialog } = await edit(custom([mockup()]));
    addPolaroid(dialog);
    const picker = await openPicker(dialog, "Change…");
    fireEvent.click(within(picker).getByRole("tab", { name: "Upload new" }));
    const file = new File(["png"], "bear.png", { type: "image/png" });
    fireEvent.change(within(picker).getByLabelText("Choose a file…"), {
      target: { files: [file] },
    });
    expect(within(picker).getByLabelText("Save as")).toHaveValue("bear.png");
    fireEvent.click(within(picker).getByRole("button", { name: "Upload and use" }));
    return { onUpdate, dialog, sent, file };
  }

  async function saved(dialog: HTMLElement, onUpdate: ReturnType<typeof vi.fn>, ref: string) {
    await waitFor(() => expect(screen.getAllByRole("dialog")).toHaveLength(1));
    save(dialog);
    expect(onUpdate).toHaveBeenCalledWith({
      media: [mockup({ overlays: [polaroid({ ref }, { fit: "fill" })] })],
    });
  }

  it("saves to common-media and uses it", async () => {
    const { onUpdate, dialog, sent, file } = await upload((name) => uploaded(name));

    await saved(dialog, onUpdate, "common-media/bear.png");
    expect(sent).toHaveBeenCalledWith(file, "bear.png", false);
  });

  it("on a taken name, offers the free name first, with how many listings use the old one", async () => {
    const { onUpdate, dialog, sent, file } = await upload((name) => {
      if (name === "bear.png") throw clash;
      return uploaded(name);
    });
    const prompt = await screen.findByRole("dialog", { name: "Replace bear.png?" });
    expect(
      within(prompt).getByText("common-media/ already has an image with this name."),
    ).toBeVisible();
    expect(within(prompt).getByText("3 listings")).toBeInTheDocument();
    expect(within(prompt).getByRole("button", { name: "Save as bear-2.png" })).toHaveFocus();

    fireEvent.click(within(prompt).getByRole("button", { name: "Save as bear-2.png" }));

    await saved(dialog, onUpdate, "common-media/bear-2.png");
    expect(sent).toHaveBeenLastCalledWith(file, "bear-2.png", false);
  });

  it("overwrites when asked", async () => {
    const { onUpdate, dialog, sent, file } = await upload((name, overwrite) => {
      if (!overwrite) throw clash;
      return uploaded(name);
    });
    const prompt = await screen.findByRole("dialog", { name: "Replace bear.png?" });
    fireEvent.click(within(prompt).getByRole("button", { name: "Overwrite" }));

    await saved(dialog, onUpdate, "common-media/bear.png");
    expect(sent).toHaveBeenLastCalledWith(file, "bear.png", true);
  });

  it("goes back to the picker on Cancel, uploading nothing more", async () => {
    const { sent } = await upload(() => {
      throw clash;
    });
    const prompt = await screen.findByRole("dialog", { name: "Replace bear.png?" });
    fireEvent.click(within(prompt).getByRole("button", { name: "Cancel" }));

    expect(screen.queryByRole("dialog", { name: "Replace bear.png?" })).toBeNull();
    expect(screen.getByRole("dialog", { name: "Choose the Polaroid's image" })).toBeVisible();
    expect(sent).toHaveBeenCalledTimes(1);
  });
});

describe("a broken Polaroid", () => {
  const GONE = custom([mockup({ overlays: [polaroid({ sample_photo: "s8" })] })]);

  it("says its image was removed, and Choose… fixes it", async () => {
    const { onUpdate, dialog } = await edit(GONE);
    expect(layers(dialog)[0]).toBe("PolaroidImage removed · bottom right");

    fireEvent.click(within(dialog).getByRole("button", { name: /Image removed/ }));
    const picker = await openPicker(dialog, "Choose…");
    fireEvent.click(within(picker).getByRole("button", { name: /Bear/ }));
    fireEvent.click(within(picker).getByRole("button", { name: "Use this image" }));
    save(dialog);

    expect(onUpdate).toHaveBeenCalledWith({
      media: [mockup({ overlays: [polaroid({ sample_photo: "s1" }, { fit: "fill" })] })],
    });
  });

  it("is not called removed while the samples are still loading", async () => {
    const { dialog } = await edit(
      custom([mockup({ overlays: [polaroid({ sample_photo: "s1" })] })]),
      null,
    );

    expect(layers(dialog)[0]).not.toMatch(/Image removed/);
  });

  it("is left out of the preview until it has an image again", async () => {
    const { dialog } = await edit(GONE);
    const preview = within(dialog).getByRole("img", { name: "Preview of image 1" });

    expect(preview.getAttribute("src")).not.toMatch(/polaroid/);
  });

  it("can be removed instead", async () => {
    const { onUpdate, dialog } = await edit(GONE);
    fireEvent.click(within(dialog).getByRole("button", { name: /Image removed/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    save(dialog);

    expect(onUpdate).toHaveBeenCalledWith({ media: [mockup()] });
  });
});
