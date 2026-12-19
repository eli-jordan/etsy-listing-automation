import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Sample, SamplesPage } from "../../../api/samples";
import { useAutosave } from "../../../hooks/useAutosave";
import type { Component, Copy, Field, Layer } from "../../../layers/core/types";
import { fakeApi, refusal } from "../../../test/api";
import { fakeCalibrator } from "../../../test/calibrator";
import { fakeListings, listingDetail } from "../../../test/listings";
import { renderAt } from "../../../test/router";
import { fakeSamples } from "../../../test/samples";
import { drag, onPhone } from "../../../test/touch";
import type { ListingDetail, TemplateMediaEntry } from "../../../types";
import { ImagesTab } from "../ImagesTab";
import { useImageEditorRoute } from "../useImageEditorRoute";

/** The image page's Layers and Sample cards on a phone (interactions.md, *Image page*, cards 2
 * and 3), saving through the listing's autosave and the layer-file routes of a fake server that
 * checks versions. */

const BADGE: Component = {
  id: "badge",
  name: "Round badge",
  size: [100, 100],
  variables: [
    { name: "top", label: "Top line", kind: "text", default: "Made for" },
    { name: "photo", label: "Photo", kind: "image", default: "{listing.sample.first_image}" },
    { name: "name", label: "Pet", kind: "text", default: "" },
  ],
  elements: [],
};
const LAYERS: Layer[] = [
  {
    id: "copy",
    type: "component",
    component: "badge",
    x: 500,
    y: 500,
    values: { name: "Hi {listing.sample.answer.name}", top: "For {{dogs}" },
  },
  { id: "text", type: "text", text: "{listing.field.tagline}" },
];
const field = (name: string, label: string, value: string): Field => ({
  name,
  label,
  kind: "text",
  value,
});
const FIELDS = [
  field("tagline", "Tagline", "Long live {listing.field.hero}"),
  field("hero", "Hero", "Rocky"),
  field("unused", "Unused", "Elsewhere"),
];
const proof = (id: string) => ({ id, model: "gpt-image-2", made_at: "2026-12-01T10:00:00Z" });
const SAMPLES = [
  { id: "s1", label: "Frenchie", proofs: [proof("v1"), proof("v2")], preferred: "v1" },
  { id: "s2", label: "Golden", proofs: [proof("v1")] },
].map((sample) => ({ answers: {}, saved_at: "2026-12-01T10:00:00Z", ...sample })) as Sample[];
const LABEL = "flat-lay-01 · black";

function Gallery({ initial }: { initial: ListingDetail }) {
  const autosave = useAutosave(initial.name, initial);
  const { detail, update, flush } = autosave;
  const editor = useImageEditorRoute({
    detail,
    update,
    flush,
    samples: SAMPLES,
    autosave,
    showImages: () => undefined,
  });
  return (
    <>
      <button type="button" onClick={() => editor.edit.onEdit?.("one")}>
        Edit one
      </button>
      <ImagesTab
        detail={detail}
        onUpdate={update}
        onFlush={flush}
        samples={SAMPLES}
        {...editor.edit}
      />
      {editor.dialog}
    </>
  );
}

function openGallery(over: Partial<ListingDetail> = {}) {
  const disk = {
    layers: LAYERS,
    version: 1,
    fields: FIELDS,
    refuse: null as Response | null,
    detail: listingDetail({
      media: [
        {
          id: "one",
          template: "flat-lay-01",
          colour: "black",
          layers: "./layers/one.yaml",
          sample: { id: "s1", proof: "v1" },
        },
      ],
      fields: Object.fromEntries(FIELDS.map(({ name, ...rest }) => [name, rest])),
      ...over,
    } as Partial<ListingDetail>),
  };
  const file = () => ({ layers: disk.layers, version: `${disk.version}` });
  fakeCalibrator().listTemplates.mockResolvedValue([]);
  fakeListings().getListing.mockImplementation(async () => disk.detail);
  fakeListings().patchListing.mockImplementation(async (_name, patch) => {
    if (disk.refuse) return disk.refuse.clone();
    disk.detail = { ...disk.detail, ...patch } as ListingDetail;
    return disk.detail;
  });
  fakeApi()
    .on("GET", "/api/graphic-components", () => [{ component: BADGE, version: "1" }])
    .on("GET", "/api/listings/{name}/layers/{entry}", file)
    .on("PUT", "/api/listings/{name}/layers/{entry}", ({ body }) => {
      if (disk.refuse) return disk.refuse.clone();
      const sent = body as { layers: Layer[]; version: string };
      if (sent.version !== `${disk.version}`) return refusal(412, "stale");
      disk.layers = sent.layers;
      disk.version += 1;
      return file();
    })
    .on("GET", "/api/listings/{name}/layers/{entry}/context", () => ({
      context: {
        listing: {
          name: "take-a-hike",
          questions: [
            { id: "q1", fills: "name", type: "text", label: "Pet name" },
            { id: "q2", fills: "photo", type: "photo", label: "Pet photo" },
          ],
          samples: [{ id: "s1", label: "Frenchie", answers: { q1: "Rocky", q2: "pug.png" } }],
        },
        image: { sample: { id: "s1", proof: "v1" }, width: 1000, height: 1000 },
        fields: disk.fields,
      },
    }));
  renderAt("/listings/take-a-hike", {
    // The image page has an address under the listing's, which stays mounted.
    "/listings/:name/*": <Gallery initial={disk.detail} />,
  });
  return disk;
}
const page = () => screen.getByRole("dialog", { name: /^Image \d+ of \d+$/ });

async function openCard() {
  fireEvent.click(await screen.findByRole("button", { name: `Open ${LABEL}` }));
  return card();
}
async function card() {
  const region = await within(page()).findByRole("region", { name: "Layers" });
  await within(region).findByRole("textbox", { name: "Top line" });
  return within(region);
}
type Card = Awaited<ReturnType<typeof card>>;
const type = (values: Card, text: string) =>
  fireEvent.change(values.getByRole("textbox", { name: "Top line" }), { target: { value: text } });
/** Back to the list, which waits for the card's edits to save. */
const back = () => fireEvent.click(within(page()).getByRole("button", { name: "Images" }));
const topOf = (layers: Layer[]) =>
  layers[0]?.type === "component" ? layers[0].values?.top : undefined;
const sampleOf = (detail: ListingDetail) => (detail.media[0] as TemplateMediaEntry).sample;

beforeEach(() => onPhone());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("offers each copy's variables and the fields the image uses, references read-only", async () => {
  openGallery();
  const values = await openCard();

  expect(values.getByRole("heading", { name: "Round badge" })).toBeVisible();
  expect(values.getByRole("textbox", { name: "Hero" })).toHaveValue("Rocky");
  expect(values.queryByText("Unused")).not.toBeInTheDocument();
  expect(values.getByRole("textbox", { name: "Top line" })).toHaveValue("For {dogs}");

  const pet = values.getByRole("group", { name: "Pet" });
  expect(pet).toHaveTextContent("Hi Pet name");
  expect(pet).toHaveTextContent("Shows Hi Rocky");
  expect(pet).toHaveTextContent("Change on desktop");
  expect(within(pet).queryByRole("button")).not.toBeInTheDocument();
  // A binding reset here could not be made again on the phone.
  expect(values.queryByRole("button", { name: "Reset Pet to default" })).not.toBeInTheDocument();
  expect(values.getByRole("group", { name: "Photo" })).toHaveTextContent("First photo");
  expect(values.getByRole("img", { name: "Photo on this image" })).toHaveAttribute(
    "src",
    "/api/layer-picture?src=pug.png&listing=take-a-hike&thumbnail=true",
  );
  expect(values.getByRole("group", { name: "Tagline" })).toHaveTextContent("Long live Hero");
  expect(
    screen.getByRole("region", { name: "Layers" }).textContent?.match(/\{(listing|var)\./),
  ).toBeNull();
  expect(values.queryByRole("button", { name: /Use a reference/ })).not.toBeInTheDocument();
});

it("has no Values sheet on a phone: an image's edit opens its page", async () => {
  openGallery();
  await screen.findByRole("button", { name: `Open ${LABEL}` });
  expect(screen.queryByRole("button", { name: /^Values for/ })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Edit one" }));

  expect(await screen.findByRole("dialog", { name: "Image 1 of 1" })).toBeVisible();
  await card();
  expect(screen.queryByRole("dialog", { name: /^Values for/ })).not.toBeInTheDocument();
});

it("saves an edit still waiting when the page closes, a typed brace staying a brace", async () => {
  const disk = openGallery();
  const values = await openCard();
  type(values, "Say {hi}");
  back();

  await waitFor(() => expect(topOf(disk.layers)).toBe("Say {{hi}"));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

it("stays with a save that failed, keeps the edit, and retries", async () => {
  const disk = openGallery();
  const values = await openCard();
  disk.refuse = refusal(500, "The disk is full");
  type(values, "Royal pet");
  back();

  expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full");
  expect(page()).toBeVisible();
  expect(values.getByRole("textbox", { name: "Top line" })).toHaveValue("Royal pet");
  disk.refuse = null;
  fireEvent.click(values.getByRole("button", { name: "Retry save" }));
  await waitFor(() => expect(topOf(disk.layers)).toBe("Royal pet"));
});

it("shows a conflict, and Use theirs loads what is on disk", async () => {
  const disk = openGallery();
  const values = await openCard();
  disk.layers = [{ ...LAYERS[0], values: { top: "Theirs" } } as Layer];
  disk.version = 7;
  type(values, "Mine");
  back();

  expect(await screen.findByRole("alert")).toHaveTextContent("changed somewhere else");
  expect(values.getByRole("textbox", { name: "Top line" })).toHaveValue("Mine");
  fireEvent.click(values.getByRole("button", { name: "Use theirs" }));
  await waitFor(() =>
    expect(values.getByRole("textbox", { name: "Top line" })).toHaveValue("Theirs"),
  );
  expect(topOf(disk.layers)).toBe("Theirs");
});

it("starts from the file as it is now, not as the gallery first read it", async () => {
  const disk = openGallery();
  await screen.findByText("2 layers");
  disk.layers = [{ ...LAYERS[0], values: { top: "From the desktop" } } as Layer];
  disk.version = 2;

  const values = await openCard();

  expect(values.getByRole("textbox", { name: "Top line" })).toHaveValue("From the desktop");
});

it("selects a copy tapped on the photo, and marks it in the card", async () => {
  openGallery();
  const values = await openCard();
  const box = await within(page()).findByRole("button", { name: "Round badge" });
  expect(box.style.left).toBe("45%");
  expect(box.style.width).toBe("10%");

  fireEvent.click(box);

  expect(box).toHaveAttribute("aria-pressed", "true");
  expect(values.getByRole("region", { name: "Round badge" })).toHaveAttribute(
    "aria-current",
    "true",
  );
});

it("moves a copy dragged on the photo, saving its new place", async () => {
  const disk = openGallery();
  await openCard();
  const box = await within(page()).findByRole("button", { name: "Round badge" });
  // The photo fills a 390px square: a 39px move is a tenth of its 1000px.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 390,
    height: 390,
  } as DOMRect);

  act(() => drag(box, [195, 195], [234, 156]));
  expect(Number.parseFloat(box.style.left)).toBeCloseTo(55);
  back();

  await waitFor(() =>
    expect(disk.layers[0]).toMatchObject({ x: 600, y: 400 } satisfies Partial<Copy>),
  );
});

it("chooses a sample for the image by its card", async () => {
  const disk = openGallery({ kind: "custom", design: {} });
  fireEvent.click(await screen.findByRole("button", { name: `Open ${LABEL}` }));
  const sample = within(await within(page()).findByRole("region", { name: "Sample" }));
  expect(sample.getByRole("radio", { name: "Frenchie" })).toBeChecked();

  fireEvent.click(sample.getByRole("radio", { name: "Golden" }));

  await waitFor(() => expect(sampleOf(disk.detail)).toEqual({ id: "s2", proof: "v1" }));
  expect(sample.getByRole("radio", { name: "Golden" })).toBeChecked();
});

it("makes a tapped proof the preferred one, after the listing saves", async () => {
  const disk = openGallery({ kind: "custom", design: {} });
  const order: string[] = [];
  fakeListings().patchListing.mockImplementation(async (_name, patch) => {
    order.push("save");
    disk.detail = { ...disk.detail, ...patch } as ListingDetail;
    return disk.detail;
  });
  fakeSamples().preferProof.mockImplementation(async (_listing, sample, proof) => {
    order.push(`prefer ${sample} ${proof}`);
    return { samples: SAMPLES } as unknown as SamplesPage;
  });
  fireEvent.click(await screen.findByRole("button", { name: `Open ${LABEL}` }));
  const sample = within(await within(page()).findByRole("region", { name: "Sample" }));

  fireEvent.click(sample.getByRole("button", { name: /^Golden, proof 1/ }));
  fireEvent.click(sample.getByRole("button", { name: /^Frenchie, proof 2/ }));

  await waitFor(() => expect(order).toContain("prefer s1 v2"));
  expect(order.indexOf("save")).toBeLessThan(order.indexOf("prefer s1 v2"));
  expect(sampleOf(disk.detail)?.id).toBe("s1");
});

it("says on the card when a chosen sample could not be saved", async () => {
  const disk = openGallery({ kind: "custom", design: {} });
  fireEvent.click(await screen.findByRole("button", { name: `Open ${LABEL}` }));
  const sample = within(await within(page()).findByRole("region", { name: "Sample" }));
  disk.refuse = refusal(500, "no");

  fireEvent.click(sample.getByRole("radio", { name: "Golden" }));

  expect(await sample.findByRole("alert")).toHaveTextContent("Couldn't save");
});
