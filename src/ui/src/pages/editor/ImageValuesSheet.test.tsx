import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Sample } from "../../api/samples";
import { useAutosave } from "../../hooks/useAutosave";
import type { Component, Field, Layer } from "../../layers/core/types";
import { fakeApi, refusal } from "../../test/api";
import { fakeCalibrator } from "../../test/calibrator";
import { fakeListings, listingDetail } from "../../test/listings";
import { renderAt } from "../../test/router";
import { onPhone } from "../../test/touch";
import type { ListingDetail } from "../../types";
import { ImagesTab } from "./ImagesTab";
import { useImageEditorRoute } from "./useImageEditorRoute";

/** The phone's Values sheet over an image's page, saving through the listing's autosave and the
 * layer-file routes of a fake server that checks versions. */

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
    x: 0,
    y: 0,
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
const SAMPLES = ["s1", "s2"].map((id) => ({
  id,
  label: id === "s1" ? "Frenchie" : "Golden",
  answers: {},
  proofs: [{ id: "v1", model: "gpt-image-2", made_at: "2026-12-01T10:00:00Z" }],
  saved_at: "2026-12-01T10:00:00Z",
})) as Sample[];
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
        image: { sample: { id: "s1", proof: "v1" } },
        fields: disk.fields,
      },
    }));
  renderAt("/listings/take-a-hike", {
    // The image page has an address under the listing's, which stays mounted.
    "/listings/:name/*": <Gallery initial={disk.detail} />,
  });
  return disk;
}
async function openValues() {
  fireEvent.click(await screen.findByRole("button", { name: `Open ${LABEL}` }));
  fireEvent.click(await screen.findByRole("button", { name: `Values for ${LABEL}` }));
  return sheet();
}
/** The sheet loads lazily, behind the image page's tap, so the first one in a run can take a
 * while: past findBy's 1s, so each test also gets longer than vitest's 5s. */
const LAZY = { timeout: 5000 };
const SLOW_TEST = 15_000;

async function sheet() {
  const dialog = await screen.findByRole("dialog", { name: `Values for ${LABEL}` }, LAZY);
  await within(dialog).findByRole("textbox", { name: "Top line" }, LAZY);
  return within(dialog);
}
type Sheet = Awaited<ReturnType<typeof sheet>>;
const type = (values: Sheet, text: string) =>
  fireEvent.change(values.getByRole("textbox", { name: "Top line" }), { target: { value: text } });
const done = (values: Sheet) => fireEvent.click(values.getByRole("button", { name: "Done" }));
const topOf = (layers: Layer[]) =>
  layers[0]?.type === "component" ? layers[0].values?.top : undefined;

beforeEach(() => onPhone());
afterEach(() => vi.unstubAllGlobals());

it(
  "offers each copy's variables and the fields the image uses, references read-only",
  async () => {
    openGallery();
    const values = await openValues();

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
    expect(screen.getByRole("dialog", { name: `Values for ${LABEL}` }).textContent).not.toMatch(
      /\{(listing|var)\./,
    );
    expect(values.queryByRole("button", { name: /Use a reference/ })).not.toBeInTheDocument();
  },
  SLOW_TEST,
);

it(
  "saves an edit still waiting when the sheet closes, a typed brace staying a brace",
  async () => {
    const disk = openGallery();
    const values = await openValues();
    type(values, "Say {hi}");
    done(values);

    await waitFor(() => expect(topOf(disk.layers)).toBe("Say {{hi}"));
    expect(screen.queryByRole("dialog", { name: /^Values for/ })).not.toBeInTheDocument();
  },
  SLOW_TEST,
);

it(
  "comes back with a save that failed, keeps the edit, and retries",
  async () => {
    const disk = openGallery();
    let values = await openValues();
    disk.refuse = refusal(500, "The disk is full");
    type(values, "Royal pet");
    done(values);

    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full");
    values = await sheet();
    expect(values.getByRole("textbox", { name: "Top line" })).toHaveValue("Royal pet");
    disk.refuse = null;
    fireEvent.click(values.getByRole("button", { name: "Retry save" }));
    await waitFor(() => expect(topOf(disk.layers)).toBe("Royal pet"));

    // A later failure is as new as the first: closing holds again before it gives up.
    await values.findByText("Saved");
    disk.refuse = refusal(500, "Still full");
    type(values, "Royal dog");
    done(values);
    expect(await screen.findByRole("alert")).toHaveTextContent("Still full");
    done(await sheet());
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: /^Values for/ })).not.toBeInTheDocument(),
    );
  },
  SLOW_TEST,
);

it(
  "shows a conflict, and Use theirs loads what is on disk",
  async () => {
    const disk = openGallery();
    const values = await openValues();
    disk.layers = [{ ...LAYERS[0], values: { top: "Theirs" } } as Layer];
    disk.version = 7;
    type(values, "Mine");
    done(values);

    expect(await screen.findByRole("alert")).toHaveTextContent("changed somewhere else");
    expect((await sheet()).getByRole("textbox", { name: "Top line" })).toHaveValue("Mine");
    fireEvent.click(values.getByRole("button", { name: "Use theirs" }));
    await waitFor(() =>
      expect(values.getByRole("textbox", { name: "Top line" })).toHaveValue("Theirs"),
    );
    expect(topOf(disk.layers)).toBe("Theirs");
  },
  SLOW_TEST,
);

it(
  "starts from the file as it is now, not as the gallery first read it",
  async () => {
    const disk = openGallery();
    await screen.findByText("2 layers");
    disk.layers = [{ ...LAYERS[0], values: { top: "From the desktop" } } as Layer];
    disk.version = 2;

    const values = await openValues();

    expect(values.getByRole("textbox", { name: "Top line" })).toHaveValue("From the desktop");
  },
  SLOW_TEST,
);

it(
  "says in the sheet when a chosen sample could not be saved",
  async () => {
    const disk = openGallery({ kind: "custom", design: {} });
    const values = await openValues();
    disk.refuse = refusal(500, "no");
    fireEvent.change(values.getByRole("combobox", { name: "Sample" }), {
      target: { value: "s2/v1" },
    });

    expect(await values.findByRole("alert")).toHaveTextContent("Couldn't save");
  },
  SLOW_TEST,
);
