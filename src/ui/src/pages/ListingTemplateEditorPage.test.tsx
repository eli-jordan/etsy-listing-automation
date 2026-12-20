import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { fakeCalibrator } from "../test/calibrator";
import { fakeListings } from "../test/listings";
import * as templatesApi from "../api/listingTemplates";
import { refusal } from "../test/api";
import { fakeListingTemplates } from "../test/listingTemplates";
import type { ListingTemplateDetail, ListingTemplateSaveResult } from "../types";
import { onPhone } from "../test/touch";
import { ListingTemplateEditorPage } from "./ListingTemplateEditorPage";

/**
 * The listing-template editor (UI doc §3; batch plan PR 6): the listing
 * editor's shell over a listing template, saved only when complete.
 */

function template(over: Partial<ListingTemplateDetail> = {}): ListingTemplateDetail {
  return {
    name: "heavyweight-tee",
    modified_at: "2026-09-27T11:38:00Z",
    garment_profile: "comfort-colors-1717",
    garment: "Comfort Colors 1717",
    colors: ["black", "ivory"],
    prices: { S: "349 NOK" },
    pricing_plan: null,
    pricing_plan_name: null,
    price_overrides: {},
    etsy: {
      description: { text: "Cotton.", ref: null },
      renewal: "auto",
      section: "Hiking tees",
      shipping_profile: null,
      variation_images: null,
    },
    media: [{ template: "flat-lay-01", colour: "black" }],
    issues: [],
    source: null,
    assets: [],
    resolved_prices: [{ size: "S", amount: "349 NOK" }],
    garment_materials: ["cotton"],
    layered_images: 0,
    description_composed: "Cotton.",
    ...over,
  };
}

function draft(): ListingTemplateDetail {
  return template({
    name: "",
    modified_at: null,
    source: { kind: "listing", name: "take-a-hike" },
  });
}

function saved(over: Partial<ListingTemplateDetail> = {}): ListingTemplateSaveResult {
  return { saved: true, issues: [], field_errors: {}, template: template(over) };
}

const NO_COLOUR = {
  severity: "block" as const,
  tab: "variants" as const,
  where: "Variants › Colours",
  message: "Turn on at least one colour.",
};

function renderAt(path: string) {
  const router = createMemoryRouter(
    [
      { path: "/listing-templates", element: <p>listing templates page</p> },
      { path: "/batches/new", element: <p>new batch</p> },
      // As in routes.tsx: a section's address keeps the editor mounted.
      {
        path: "/listing-templates/new",
        element: <ListingTemplateEditorPage />,
        children: [{ path: ":section", element: null }],
      },
      {
        path: "/listing-templates/:name",
        element: <ListingTemplateEditorPage />,
        children: [{ path: ":section", element: null }],
      },
    ],
    { initialEntries: [path] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

/** Listing Details' body: the one edit every test can make without a
 * garment profile loaded. */
async function editBody(text: string) {
  fireEvent.click(screen.getByText("Listing Details"));
  const body = await screen.findByLabelText("Description body");
  fireEvent.change(body, { target: { value: text } });
  fireEvent.blur(body);
}

beforeEach(() => {
  fakeCalibrator().listTemplates.mockResolvedValue([]);
  fakeCalibrator().listDesigns.mockResolvedValue([
    { id: "bundled-grid", label: "Grid / ruler target", source: "bundled" },
  ]);
  fakeListings().listGarmentProfiles.mockResolvedValue([]);
  fakeListings().listListingDesigns.mockResolvedValue([
    { name: "night-hike-club", file: "designs/night-hike-club.png" },
  ]);
  fakeListings().listEtsySections.mockResolvedValue({ available: false, sections: [] });
  fakeListings().listCommonCopy.mockResolvedValue([]);
});

afterEach(() => vi.restoreAllMocks());

describe("ListingTemplateEditorPage, unsaved (UI doc §1)", () => {
  it("opens on the draft with the name field focused and the real tabs", async () => {
    const get = vi.spyOn(templatesApi, "getListingTemplateDraft").mockResolvedValue(draft());
    renderAt("/listing-templates/new?from_listing=take-a-hike");

    const field = await screen.findByLabelText("Template name");
    expect(field).toHaveValue("");
    expect(field).toHaveFocus();
    expect(screen.getByText("Not saved — name this template to save it")).toBeInTheDocument();
    expect(document.querySelector(".tabs")).toHaveTextContent(
      "VariantsPricingListing ImagesListing Details",
    );
    expect(get).toHaveBeenCalledWith({ kind: "listing", name: "take-a-hike" });
  });

  it("naming it writes it with the edits made before, and opens it by name", async () => {
    vi.spyOn(templatesApi, "getListingTemplateDraft").mockResolvedValue(draft());
    const create = vi
      .spyOn(templatesApi, "createListingTemplate")
      .mockResolvedValue(saved({ etsy: { ...template().etsy, description: { text: "Linen." } } }));
    const { router } = renderAt("/listing-templates/new?from_listing=take-a-hike");
    await screen.findByLabelText("Template name");
    await editBody("Linen.");

    const field = screen.getByLabelText("Template name");
    fireEvent.change(field, { target: { value: "heavyweight-tee" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listing-templates/heavyweight-tee"),
    );
    const [name, source, document] = create.mock.calls[0] ?? [];
    expect(name).toBe("heavyweight-tee");
    expect(source).toEqual({ kind: "listing", name: "take-a-hike" });
    expect(document).toMatchObject({ etsy: { description: { text: "Linen.", ref: null } } });
    expect(document).not.toHaveProperty("design");
    expect(document).not.toHaveProperty("brief");
  });

  it.each([
    [1, "The layers on 1 image won’t be in this template. The listing keeps them."],
    [2, "The layers on 2 images won’t be in this template. The listing keeps them."],
  ])("says the layers on %i of the listing's images stay behind", async (images, words) => {
    vi.spyOn(templatesApi, "getListingTemplateDraft").mockResolvedValue({
      ...draft(),
      layered_images: images,
    });
    renderAt("/listing-templates/new?from_listing=take-a-hike");

    expect(await screen.findByText(words)).toBeVisible();
  });

  it("says nothing of layers when the listing has none, or once the template is saved", async () => {
    vi.spyOn(templatesApi, "getListingTemplateDraft").mockResolvedValue(draft());
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    const { router } = renderAt("/listing-templates/new?from_listing=take-a-hike");
    await screen.findByLabelText("Template name");
    expect(screen.queryByText(/The layers on/)).toBeNull();

    await act(() => router.navigate("/listing-templates/heavyweight-tee"));
    await screen.findByRole("button", { name: "Clone" });
    expect(screen.queryByText(/The layers on/)).toBeNull();
  });

  it("offers no Clone or Delete before the template is saved", async () => {
    vi.spyOn(templatesApi, "getListingTemplateDraft").mockResolvedValue(draft());
    renderAt("/listing-templates/new?from_listing=take-a-hike");

    await screen.findByLabelText("Template name");
    expect(screen.queryByRole("button", { name: "Clone" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("clones from a listing template with the same unsaved state", async () => {
    const get = vi.spyOn(templatesApi, "getListingTemplateDraft").mockResolvedValue({
      ...draft(),
      source: { kind: "listing-template", name: "heavyweight-tee" },
    });
    renderAt("/listing-templates/new?from_template=heavyweight-tee");

    expect(await screen.findByLabelText("Template name")).toHaveValue("");
    expect(get).toHaveBeenCalledWith({ kind: "listing-template", name: "heavyweight-tee" });
  });
});

describe("ListingTemplateEditorPage, saved", () => {
  it("has a head with no status and no Deploy, and the template's file", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    renderAt("/listing-templates/heavyweight-tee");

    fireEvent.click(await screen.findByRole("button", { name: /^Saved / }));
    expect(screen.getByText("listing-templates/heavyweight-tee/template.yaml")).toBeInTheDocument();
    expect(screen.getByText("Listing templates")).toBeInTheDocument();
    expect(screen.queryByText("Draft")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Deploy/ })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Create listing template" }),
    ).not.toBeInTheDocument();
  });

  it("clones the saved template into the unsaved name-it state (UI doc §3)", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    const { router } = renderAt("/listing-templates/heavyweight-tee");

    fireEvent.click(await screen.findByRole("button", { name: "Clone" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/listing-templates/new"));
    expect(router.state.location.search).toBe("?from_template=heavyweight-tee");
  });

  it("stays on the template when a failed save would leave an edit out of the clone", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    const put = fakeListingTemplates().putListingTemplate.mockResolvedValue(
      refusal(500, "Internal Server Error"),
    );
    const { router } = renderAt("/listing-templates/heavyweight-tee");
    await screen.findByRole("button", { name: "Clone" });
    await editBody("An incomplete edit.");

    fireEvent.click(screen.getByRole("button", { name: "Clone" }));

    await waitFor(() => expect(put).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve));
    });
    expect(router.state.location.pathname).toBe("/listing-templates/heavyweight-tee");
  });

  it("deletes the saved template after asking, and leaves for the templates page", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    const del = fakeListingTemplates().deleteListingTemplate.mockResolvedValue(undefined);
    renderAt("/listing-templates/heavyweight-tee");

    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    const dialog = screen.getByRole("dialog", { name: "Delete heavyweight-tee?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("listing templates page")).toBeInTheDocument();
    expect(del).toHaveBeenCalledWith("heavyweight-tee");
  });

  it("keeps the preview design out of the saved document, and resets it on remount", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    const put = fakeListingTemplates().putListingTemplate.mockResolvedValue(saved());
    const first = renderAt("/listing-templates/heavyweight-tee");

    expect(await screen.findByText("Preview design: Grid / ruler target")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Change preview design" }));
    fireEvent.click(await screen.findByRole("button", { name: /night-hike-club/ }));
    expect(screen.getByText("Preview design: night-hike-club")).toBeInTheDocument();
    await editBody("Linen.");

    await waitFor(() => expect(put).toHaveBeenCalled());
    const document = put.mock.calls[0]?.[1] ?? {};
    expect(JSON.stringify(document)).not.toContain("night-hike-club");
    expect(document).not.toHaveProperty("design");

    first.unmount();
    renderAt("/listing-templates/heavyweight-tee");
    expect(await screen.findByText("Preview design: Grid / ruler target")).toBeInTheDocument();
  });

  it("an incomplete edit is not saved: the head, the banner and the badge say so", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    fakeListingTemplates().putListingTemplate.mockResolvedValue({
      saved: false,
      issues: [NO_COLOUR],
      field_errors: {},
      template: null,
    });
    renderAt("/listing-templates/heavyweight-tee");
    await screen.findByRole("button", { name: /^Saved / });

    await editBody("Linen.");

    expect(
      await screen.findByText("Not saved — fix the highlighted field and it will be written"),
    ).toBeInTheDocument();
    expect(screen.getByText("1 to fix before this template saves")).toBeInTheDocument();
    expect(screen.getByText("Last complete version is kept until then")).toBeInTheDocument();
    expect(screen.queryByText("Prevents deploying")).not.toBeInTheDocument();
    const variants = screen.getByText("Variants");
    expect(within(variants).getByText("1")).toHaveClass("tab-badge");
    // The seller's value is still on screen.
    expect(screen.getByLabelText("Description body")).toHaveValue("Linen.");
  });

  it("warns before navigating away from an unsaved edit", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    fakeListingTemplates().putListingTemplate.mockResolvedValue({
      saved: false,
      issues: [NO_COLOUR],
      field_errors: {},
      template: null,
    });
    const { router } = renderAt("/listing-templates/heavyweight-tee");
    await screen.findByRole("button", { name: /^Saved / });
    await editBody("Linen.");
    await screen.findByText("1 to fix before this template saves");
    // `useBlocker` arms itself in a passive effect, after the render that
    // shows the issue commits. Flush it, so the click below meets the armed
    // warning rather than racing it on a busy runner.
    await act(async () => {});

    fireEvent.click(screen.getByText("Listing templates"));

    const dialog = await screen.findByRole("dialog", {
      name: "Leave without saving this listing template?",
    });
    expect(router.state.location.pathname).toBe("/listing-templates/heavyweight-tee");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(router.state.location.pathname).toBe("/listing-templates/heavyweight-tee");

    fireEvent.click(screen.getByText("Listing templates"));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Leave" }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/listing-templates"));
  });

  it("renames by the name field, exactly like a listing", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    const rename = fakeListingTemplates().renameListingTemplate.mockResolvedValue(
      template({ name: "everyday-tee" }),
    );
    const { router } = renderAt("/listing-templates/heavyweight-tee");
    await screen.findByRole("button", { name: /^Saved / });

    await act(async () => {
      fireEvent.doubleClick(screen.getByText("heavyweight-tee"));
    });
    const field = screen.getByLabelText("Template name");
    fireEvent.change(field, { target: { value: "everyday-tee" } });
    fireEvent.keyDown(field, { key: "Enter" });

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listing-templates/everyday-tee"),
    );
    expect(rename).toHaveBeenCalledWith("heavyweight-tee", "everyday-tee");
  });
});

/** On a phone the template opens on the listing's page of sections (phone listing editor). */
describe("ListingTemplateEditorPage on a phone", () => {
  beforeEach(() => onPhone());
  afterEach(() => vi.unstubAllGlobals());

  it("lists the template's sections, with ⋯ but no Mark reviewed or Deploy", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    const { router } = renderAt("/listing-templates/heavyweight-tee");

    const list = await screen.findByRole("list", { name: "Sections" });
    expect(
      within(list)
        .getAllByRole("listitem")
        .map((row) => row.querySelector(".section-row__name")?.textContent),
    ).toEqual(["Design", "Variants", "Pricing", "Listing images", "Listing details"]);
    expect(screen.queryByRole("button", { name: /Deploy/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Mark reviewed/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const sheet = within(screen.getByRole("dialog", { name: "heavyweight-tee" }));
    expect(sheet.getByRole("button", { name: "Clone" })).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    fireEvent.click(sheet.getByRole("button", { name: "Clone" }));
    await waitFor(() =>
      expect(router.state.location.search).toBe("?from_template=heavyweight-tee"),
    );
    await act(() => router.navigate("/listing-templates/heavyweight-tee"));
    await screen.findByRole("list", { name: "Sections" });

    fireEvent.click(screen.getByRole("link", { name: /^Variants/ }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listing-templates/heavyweight-tee/variants"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to Template" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listing-templates/heavyweight-tee"),
    );
  });

  it("says on the Design row that each listing brings its own PNG", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    renderAt("/listing-templates/heavyweight-tee");

    const design = await screen.findByRole("link", { name: /^Design/ });
    expect(design).toHaveTextContent("One PNG per listing");
  });

  it("pins Start batch beside ⋯, which writes the edits and opens the new batch flow", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    const { router } = renderAt("/listing-templates/heavyweight-tee");

    const pins = await screen.findByRole("group", { name: "Template actions" });
    fireEvent.click(within(pins).getByRole("button", { name: "Start batch" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/batches/new"));
    expect(router.state.location.search).toBe("?template=heavyweight-tee");
  });

  it("names the template in place under a Listing template tag", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    renderAt("/listing-templates/heavyweight-tee");

    fireEvent.click(await screen.findByTitle("Tap to rename"));
    expect(screen.getByLabelText("Template name")).toHaveValue("heavyweight-tee");
    expect(screen.getByText("Listing template")).toHaveClass("tag");
  });

  it("holds Start batch until a template made from a listing is named", async () => {
    vi.spyOn(templatesApi, "getListingTemplateDraft").mockResolvedValue(draft());
    renderAt("/listing-templates/new?from_listing=take-a-hike");

    const pins = await screen.findByRole("group", { name: "Template actions" });
    expect(within(pins).getByRole("button", { name: "Start batch" })).toBeDisabled();
  });

  it("has no AI Mode or related listings in its Listing details", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    renderAt("/listing-templates/heavyweight-tee/details");

    expect(await screen.findByRole("heading", { name: "Listing details" })).toBeInTheDocument();
    expect(await screen.findByLabelText("Description body")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /AI Mode/ })).toBeNull();
    expect(screen.queryByText("Related listings")).toBeNull();
  });

  it("opens the Design section on the preview design choice", async () => {
    fakeListingTemplates().getListingTemplate.mockResolvedValue(template());
    renderAt("/listing-templates/heavyweight-tee/design");

    expect(await screen.findByRole("heading", { name: "Design" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change preview design" })).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Sections" })).toBeNull();
  });
});
