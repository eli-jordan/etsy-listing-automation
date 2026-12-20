import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListingSave } from "../../hooks/listingAutosave";
import {
  type FakeAiRuns,
  aiRunSummary,
  fakeAiRuns,
  listingProposal,
  marketEvent,
  phaseEvent,
  proposalEvent,
  queriesEvent,
  stepEvent,
} from "../../test/aiRuns";
import { mockSeoReadiness, runDelivers, seoNotReady, seoReadiness } from "../../test/editor";
import { deferred } from "../../test/helpers";
import { MARKET_QUERIES, marketSnapshot } from "../../test/market";
import type { ListingDetail, SeoReadinessResponse } from "../../types";
import { DetailsTab as DetailsTabView } from "./DetailsTab";
import { useAiSeoMode } from "./aiSeo/useAiSeoMode";
import { listingDetail, listingEtsy, fakeListings } from "../../test/listings";
import { onPhone } from "../../test/touch";
import { MarketListingsPanel } from "./market/MarketListingsPanel";

let runs: FakeAiRuns;

beforeEach(() => {
  localStorage.clear();
  runs = fakeAiRuns();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** The tab with AI Mode attached, exactly as `ListingEditorShell` mounts it: the harness
 * supplies the real hook rather than a stub, so the tests exercise what the tab does with it. */
function DetailsTab(props: {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
  save?: ListingSave;
}) {
  const aiSeo = useAiSeoMode(props.detail, props.onUpdate, props.onFlush, props.save);
  return (
    <DetailsTabView
      detail={props.detail}
      onUpdate={props.onUpdate}
      onFlush={props.onFlush}
      aiSeo={aiSeo}
    />
  );
}

type Etsy = ListingDetail["etsy"];

function detail(over: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({
    design: {},
    etsy: listingEtsy({ tags: ["Botanical", "Gift"] }),
    pricing_plan_name: "tee-basic",
    resolved_prices: [{ size: "S", amount: "349 NOK" }],
    ...over,
  });
}

function etsy(over: Partial<Etsy>): Partial<ListingDetail> {
  return { etsy: listingEtsy({ tags: ["Botanical", "Gift"], ...over }) };
}

function described(lead: string, text: string | null, ref: string | null = null) {
  return etsy({ description: { lead, text, ref } });
}

function renderTab(over: Partial<ListingDetail> = {}) {
  const onUpdate = vi.fn();
  const onFlush = vi.fn();
  const view = render(<DetailsTab detail={detail(over)} onUpdate={onUpdate} onFlush={onFlush} />);
  return { ...view, onUpdate, onFlush };
}

function mockSections(available: boolean, sections: { id: number; title: string }[] = []) {
  fakeListings().listEtsySections.mockResolvedValue({ available, sections });
}

const TEES_AND_HOODIES = [
  { id: 1, title: "Tees" },
  { id: 2, title: "Hoodies" },
];

describe("DetailsTab for a listing template", () => {
  function renderTemplate(over: Partial<ListingDetail> = {}) {
    mockSections(false);
    fakeListings().listCommonCopy.mockResolvedValue([]);
    const onUpdate = vi.fn();
    render(
      <DetailsTabView
        kind="listing-template"
        detail={detail(over)}
        onUpdate={onUpdate}
        onFlush={vi.fn()}
      />,
    );
    return onUpdate;
  }

  /* UI doc §3: Brief, Title, Tags, Description lead and AI Mode are written
     for each listing in a batch, so a listing template has none of them. */
  it("has none of the design-specific fields, and says where the lead goes", () => {
    renderTemplate(etsy({ section: "Hiking tees" }));

    for (const label of ["Brief", "Title", "Description Lead"]) {
      expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
    }
    expect(screen.queryByText("Tags")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /AI Mode/ })).not.toBeInTheDocument();
    expect(screen.getByText("Description Body")).toBeInTheDocument();
    expect(screen.getByLabelText("Section")).toHaveValue("Hiking tees");
    expect(
      screen.getByText("Each listing's own description lead is placed above this body."),
    ).toBeInTheDocument();
  });

  it("still edits the description body", () => {
    const onUpdate = renderTemplate();

    fireEvent.change(screen.getByLabelText("Description body"), { target: { value: "Cotton." } });

    expect(onUpdate).toHaveBeenCalledWith({
      etsy: { description: { lead: "", text: "Cotton.", ref: null } },
    });
  });
});

describe("DetailsTab", () => {
  it("shows and edits the brief through normal autosave", () => {
    const { onUpdate, onFlush } = renderTab({ brief: "A hiking shirt." });

    const brief = screen.getByRole("textbox", { name: "Brief" });
    expect(brief).toHaveValue("A hiking shirt.");
    expect(brief).toHaveAttribute(
      "placeholder",
      "Describe the design and include any exact words shown in it.",
    );
    fireEvent.change(brief, { target: { value: "A trail shirt." } });
    fireEvent.blur(brief);
    expect(onUpdate).toHaveBeenCalledWith({ brief: "A trail shirt." });
    expect(onFlush).toHaveBeenCalled();
  });

  it("renders the title, description lead and tags, counted against Etsy's limits", () => {
    /* The limits are Etsy's and the server refuses past them, so the counters are what stop
       a long title being typed blind and rejected on save. */
    renderTab(etsy({ title: "Take A Hike Tee" }));

    expect(screen.getByLabelText("Title")).toHaveValue("Take A Hike Tee");
    expect(screen.getByLabelText("Description Lead")).toHaveValue("");
    expect(screen.getByText("Botanical")).toBeInTheDocument();
    expect(screen.getByText("Gift")).toBeInTheDocument();
    expect(screen.getByText("15 / 140")).toBeInTheDocument();
    expect(screen.getByText("2 / 13")).toBeInTheDocument();
  });

  it("counts an empty title as zero, not as a sentinel to hide", () => {
    renderTab();
    expect(screen.getByText("0 / 140")).toBeInTheDocument();
  });

  it("typing in the description lead patches the structured value, preserving the body", () => {
    const { onUpdate } = renderTab(described("", "Printed to order."));
    fireEvent.change(screen.getByLabelText("Description Lead"), {
      target: { value: "A relaxed tee." },
    });
    expect(onUpdate).toHaveBeenCalledWith({
      etsy: { description: { lead: "A relaxed tee.", text: "Printed to order.", ref: null } },
    });
  });

  it("defaults the body source to inline and shows the stored text", () => {
    renderTab(described("", "Printed to order."));
    expect(screen.getByLabelText("Description Body")).toHaveTextContent("Write inline body");
    expect(screen.getByLabelText("Description body")).toHaveValue("Printed to order.");
  });

  it("typing the inline body patches the structured value, preserving the lead", () => {
    const { onUpdate } = renderTab(described("A relaxed tee.", ""));
    fireEvent.change(screen.getByLabelText("Description body"), {
      target: { value: "Printed to order." },
    });
    expect(onUpdate).toHaveBeenCalledWith({
      etsy: { description: { lead: "A relaxed tee.", text: "Printed to order.", ref: null } },
    });
  });

  it("offers every common-copy file as a body-source option", async () => {
    fakeListings().listCommonCopy.mockResolvedValue([
      { ref: "common-copy/comfort-colors.md", title: "Comfort Colors care and fit" },
      { ref: "common-copy/generic-care.md", title: "Generic care" },
    ]);
    renderTab();
    await userEvent.click(screen.getByLabelText("Description Body"));
    expect(
      await screen.findByRole("option", { name: "Comfort Colors care and fit" }),
    ).toBeInTheDocument();
    expect(screen.getByText("common-copy/comfort-colors.md")).toBeInTheDocument();
    expect(screen.getByText("common-copy/generic-care.md")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Generic care" })).toBeInTheDocument();
  });

  it("filters common copy by title and summary", async () => {
    fakeListings().listCommonCopy.mockResolvedValue([
      { ref: "common-copy/comfort.md", title: "Comfort Colors", summary: "Care and fit" },
      { ref: "common-copy/shipping.md", title: "Shipping", summary: "Delivery notes" },
    ]);
    renderTab();

    await userEvent.click(screen.getByLabelText("Description Body"));
    const search = screen.getByRole("searchbox", { name: "Search description body sources" });
    await userEvent.type(search, "care");
    expect(screen.getByRole("option", { name: /Comfort Colors/ })).toBeInTheDocument();
    expect(screen.getByText("common-copy/comfort.md")).toBeInTheDocument();
    expect(screen.queryByText("Care and fit")).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Shipping/ })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Write inline body" })).toBeInTheDocument();
  });

  it("selecting a common-copy file sets the ref and clears any inline text", async () => {
    fakeListings().listCommonCopy.mockResolvedValue([
      { ref: "common-copy/comfort-colors.md", title: "Comfort Colors care and fit" },
    ]);
    const { onUpdate } = renderTab(described("A relaxed tee.", "Printed to order."));
    await userEvent.click(screen.getByLabelText("Description Body"));
    await userEvent.click(
      await screen.findByRole("option", { name: "Comfort Colors care and fit" }),
    );

    expect(onUpdate).toHaveBeenCalledWith({
      etsy: {
        description: { lead: "A relaxed tee.", text: null, ref: "common-copy/comfort-colors.md" },
      },
    });
  });

  it("switching back to inline body clears any stored ref", async () => {
    const { onUpdate } = renderTab(
      described("A relaxed tee.", null, "common-copy/comfort-colors.md"),
    );

    await userEvent.click(screen.getByLabelText("Description Body"));
    await userEvent.click(screen.getByRole("option", { name: "Write inline body" }));

    expect(onUpdate).toHaveBeenCalledWith({
      etsy: { description: { lead: "A relaxed tee.", text: "", ref: null } },
    });
  });

  it("hides the inline body when a common-copy file is selected", async () => {
    const summary = "Care and fit notes shared across every Comfort Colors listing.";
    fakeListings().listCommonCopy.mockResolvedValue([
      { ref: "common-copy/comfort-colors.md", title: "Comfort Colors care and fit", summary },
    ]);
    renderTab(described("", null, "common-copy/comfort-colors.md"));
    expect(await screen.findByLabelText("Description Body")).toHaveTextContent(
      "Comfort Colors care and fit",
    );
    expect(screen.queryByLabelText("Description body")).not.toBeInTheDocument();
    expect(screen.queryByText(summary)).not.toBeInTheDocument();
    expect(screen.queryByText("common-copy/comfort-colors.md")).not.toBeInTheDocument();
  });

  it.each([
    ["a description reference that will not resolve", "'common-copy/missing.md': file not found"],
    [
      "the empty lead, which blocks deployment",
      "etsy.description.lead is empty. The lead is the opening paragraph a shopper reads, and deployment is blocked until it is set.",
    ],
  ])("shows the description issue for %s", (_, message) => {
    renderTab({
      issues: [
        { severity: "block", tab: "details", where: "Listing Details › Description", message },
      ],
    });
    expect(screen.getByText(message)).toBeInTheDocument();
  });

  it("renders the server-composed description without re-joining lead and body itself", () => {
    renderTab({
      ...described("A relaxed tee.", "Printed to order."),
      // Deliberately not what a naive `${lead}\n\n${text}` join would produce -- this proves
      // the preview renders the server's own value rather than recomputing it.
      description_composed: "A relaxed tee. Printed to order. (composed server-side)",
    });
    const previewLink = screen.getByRole("button", { name: "Description preview" });
    expect(screen.queryByRole("region", { name: "Description preview" })).not.toBeInTheDocument();
    fireEvent.click(previewLink);
    expect(screen.getByRole("region", { name: "Description preview" })).toHaveTextContent(
      "A relaxed tee. Printed to order. (composed server-side)",
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Description preview" })).not.toBeInTheDocument();
    expect(previewLink).toHaveFocus();
  });

  it("typing in the title updates etsy.title, and blur flushes so a tab switch keeps it", () => {
    const { onUpdate, onFlush } = renderTab();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Take A Hike Tee" } });
    expect(onUpdate).toHaveBeenCalledWith({ etsy: { title: "Take A Hike Tee" } });
    fireEvent.blur(screen.getByLabelText("Title"));
    expect(onFlush).toHaveBeenCalled();
  });

  it("grows the brief and the description lead with their text on a phone", () => {
    renderTab();
    for (const label of ["Brief", "Description Lead"])
      expect(screen.getByLabelText(label)).toHaveClass("phone:[field-sizing:content]");
  });

  it("keeps the desktop title a one-line input", () => {
    renderTab();
    expect(screen.getByLabelText("Title").tagName).toBe("INPUT");
  });

  it("shows a field error inline under the title", () => {
    renderTab({ field_errors: { "etsy.title": "title is too long" } });
    expect(screen.getByText("title is too long")).toBeInTheDocument();
  });

  it("removes a tag when its × is clicked", () => {
    const { onUpdate } = renderTab();
    fireEvent.click(screen.getByText("Botanical").querySelector(".chip__x") as Element);
    expect(onUpdate).toHaveBeenCalledWith({ etsy: { tags: ["Gift"] } });
  });

  it("adds tags typed comma-separated on Enter", () => {
    const { onUpdate } = renderTab();
    const draft = screen.getByPlaceholderText(/Type or paste tags/);
    fireEvent.change(draft, { target: { value: "hiking, outdoors" } });
    fireEvent.keyDown(draft, { key: "Enter" });
    expect(onUpdate).toHaveBeenCalledWith({
      etsy: { tags: ["Botanical", "Gift", "hiking", "outdoors"] },
    });
  });

  it("shows no tags placeholder when the list is empty", () => {
    renderTab(etsy({ tags: [] }));
    expect(screen.getByText("No tags yet")).toBeInTheDocument();
  });

  it("does not show garment materials in listing details", () => {
    renderTab({ garment_materials: ["cotton", "水性インク"] });
    expect(screen.queryByLabelText("Materials")).not.toBeInTheDocument();
    expect(screen.queryByText("cotton")).not.toBeInTheDocument();
  });

  it("shows a section dropdown once the shop's sections are known", async () => {
    mockSections(true, TEES_AND_HOODIES);
    const { onUpdate } = renderTab(etsy({ section: "Tees" }));
    await screen.findByText("Hoodies");
    expect(screen.getByLabelText("Section")).toHaveValue("1");
    fireEvent.change(screen.getByLabelText("Section"), { target: { value: "2" } });
    expect(onUpdate).toHaveBeenCalledWith({ etsy: { section: "Hoodies" } });
  });

  it("creates and selects a new shop section from the dropdown", async () => {
    mockSections(true, TEES_AND_HOODIES);
    const create = fakeListings().createEtsySection.mockResolvedValue({
      id: 3,
      title: "Trail Gear",
    });
    const user = userEvent.setup();
    const { onUpdate, onFlush } = renderTab(etsy({ section: "Tees" }));

    await screen.findByRole("option", { name: "Hoodies" });
    await user.selectOptions(screen.getByLabelText("Section"), "create");
    await user.type(screen.getByLabelText("New section name"), "  Trail Gear  ");
    await user.click(screen.getByRole("button", { name: "Create section" }));

    expect(create).toHaveBeenCalledWith("Trail Gear");
    expect(onUpdate).toHaveBeenCalledWith({ etsy: { section: "Trail Gear" } });
    expect(onFlush).toHaveBeenCalled();
    expect(screen.queryByLabelText("New section name")).not.toBeInTheDocument();
  });

  it("falls back to a text field when no shop sections are available", async () => {
    mockSections(false);
    renderTab();
    const field = await screen.findByLabelText("Section");
    expect(field.tagName).toBe("INPUT");
  });

  it("can create the first section in an available empty shop", async () => {
    mockSections(true);
    renderTab();

    await waitFor(() => expect(screen.getByLabelText("Section").tagName).toBe("SELECT"));
    expect(screen.getByRole("option", { name: "Create new section…" })).toBeInTheDocument();
  });
});

describe("DetailsTab AI Mode", () => {
  const READY: Partial<ListingDetail> = {
    design: { default: "designs/take-a-hike.png" },
    brief: "A relaxed hiking tee.",
    garment_product_type: "tee",
    garment_brand: "Comfort Colors",
    garment_model: "1717",
  };

  const aiModeButton = () => screen.getByRole("button", { name: /AI Mode/i });
  const region = (name: string) => screen.getByRole("region", { name });

  /** A ready listing whose AI Mode run has delivered its drawers. */
  async function withDrawers() {
    mockSeoReadiness();
    const view = renderTab(READY);
    await userEvent.click(await screen.findByRole("button", { name: /AI Mode/i }));
    await runDelivers(runs, listingProposal());
    await screen.findByRole("region", { name: "title AI suggestions" });
    return view;
  }

  it("shows disabled AI Mode without a design and brief", () => {
    renderTab();
    expect(aiModeButton()).toBeDisabled();
  });

  it("asks readiness with an empty brief, and again after the listing changes", async () => {
    const readiness = mockSeoReadiness()
      .mockResolvedValueOnce(seoNotReady("prompts/brief.md is missing"))
      .mockResolvedValueOnce(seoReadiness());
    const { rerender } = renderTab({ ...READY, brief: "" });

    await waitFor(() => expect(readiness).toHaveBeenCalledTimes(1));
    expect(aiModeButton()).toBeDisabled();

    rerender(
      <DetailsTab
        detail={detail({ ...READY, modified_at: "2026-09-17T10:00:01Z" })}
        onUpdate={vi.fn()}
        onFlush={vi.fn()}
      />,
    );
    await waitFor(() => expect(aiModeButton()).toBeEnabled());
    expect(readiness).toHaveBeenCalledTimes(2);
  });

  it("rechecks readiness after save even when modified_at is unchanged", async () => {
    const readiness = mockSeoReadiness()
      .mockResolvedValueOnce(seoNotReady("the listing brief is empty"))
      .mockResolvedValueOnce(seoReadiness());
    const current = detail(READY);
    const tab = (save: ListingSave) => (
      <DetailsTab detail={current} onUpdate={vi.fn()} onFlush={vi.fn()} save={save} />
    );
    const { rerender } = render(tab({ kind: "saved", savedAt: 1 }));
    await waitFor(() => expect(readiness).toHaveBeenCalledTimes(1));
    expect(aiModeButton()).toBeDisabled();

    rerender(tab({ kind: "saving" }));
    rerender(tab({ kind: "saved", savedAt: 2 }));
    await waitFor(() => expect(aiModeButton()).toBeEnabled());
    expect(readiness).toHaveBeenCalledTimes(2);
  });

  it("keeps AI Mode disabled when the readiness endpoint says no", async () => {
    const answer = deferred<SeoReadinessResponse>();
    mockSeoReadiness().mockReturnValue(answer.promise);
    renderTab(READY);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Checking AI setup...");

    // Disabled while checking proves nothing; the refusal must have landed.
    await act(async () => {
      answer.resolve(seoNotReady("No AI provider is ready."));
      await answer.promise;
    });

    await waitFor(() =>
      expect(screen.getByRole("tooltip")).toHaveTextContent("No AI provider is ready."),
    );
    expect(aiModeButton()).toBeDisabled();
  });

  it("renders AI Mode once the readiness endpoint says ready", async () => {
    mockSeoReadiness();
    renderTab(READY);
    expect(await screen.findByRole("button", { name: /AI Mode/i })).toBeEnabled();
  });

  it("reveals all three drawers after a successful request and focuses the first title option", async () => {
    await withDrawers();

    expect(region("tag AI suggestions")).toBeInTheDocument();
    expect(region("description lead AI suggestions")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: /Title A/ })).toHaveFocus());
  });

  it("returns focus to the AI Mode button once the last drawer resolves", async () => {
    await withDrawers();

    await userEvent.click(screen.getByRole("button", { name: /Title A/ }));
    await userEvent.click(
      within(region("tag AI suggestions")).getByRole("button", { name: /close/i }),
    );
    await userEvent.click(screen.getByRole("button", { name: /Lead A/ }));

    await waitFor(() => expect(aiModeButton()).toHaveFocus());
  });

  it("applies the chosen title through the normal autosave path", async () => {
    const { onUpdate, onFlush } = await withDrawers();

    await userEvent.click(screen.getByRole("button", { name: /Title B/ }));

    expect(onUpdate).toHaveBeenCalledWith({ etsy: { title: "Title B" } });
    expect(onFlush).toHaveBeenCalled();
  });

  it("keeps an out-of-date proposal's choices usable and names what changed", async () => {
    mockSeoReadiness();
    runs.cached.proposal = listingProposal({
      stale: { is_stale: true, reasons: ["brief edited since"] },
    });
    const { onUpdate } = renderTab(READY);
    const drawer = await screen.findByRole("region", { name: "title AI suggestions" });

    expect(
      within(drawer).getByText("Out of date: brief edited since. Still usable"),
    ).toBeInTheDocument();
    await userEvent.click(within(drawer).getByRole("button", { name: /Title B/ }));
    expect(onUpdate).toHaveBeenCalledWith({ etsy: { title: "Title B" } });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens only the sections of the cached proposal the seller has not resolved", async () => {
    mockSeoReadiness();
    runs.cached.proposal = listingProposal({
      resolution: { title: "accepted", tags: "dismissed", lead: "pending" },
    });

    renderTab(READY);

    expect(
      await screen.findByRole("region", { name: "description lead AI suggestions" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "title AI suggestions" })).toBeNull();
    expect(screen.queryByRole("region", { name: "tag AI suggestions" })).toBeNull();
  });

  it("shows a Try again failure state without changing any listing field", async () => {
    mockSeoReadiness();
    const { onUpdate } = renderTab(READY);
    await userEvent.click(await screen.findByRole("button", { name: /AI Mode/i }));
    await waitFor(() => expect(runs.streams).toHaveLength(1));
    runs.emit(phaseEvent("failed"));

    expect(await screen.findByText(/couldn.t generate/i)).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
  });
});

describe("DetailsTab top listings panel", () => {
  const WITH_DESIGN = { design: { default: "designs/take-a-hike.png" }, brief: "A relaxed tee." };

  const fieldset = () => screen.getByRole("group", { name: "Listing details" });
  const panel = () => screen.getByRole("complementary", { name: "Similar Etsy Listings" });

  /** The tab following a run that is under way. */
  async function followingARun() {
    runs.find.mockResolvedValue(aiRunSummary());
    renderTab(WITH_DESIGN);
    await waitFor(() => expect(runs.streams).toHaveLength(1));
  }

  it("shows no panel when there is no search to show", async () => {
    renderTab(WITH_DESIGN);

    await waitFor(() => expect(runs.market).toHaveBeenCalledWith("take-a-hike"));
    expect(screen.queryByRole("complementary", { name: "Similar Etsy Listings" })).toBeNull();
    expect(fieldset()).toBeVisible();
  });

  it("shows the last search alongside the fields, not in place of them", async () => {
    runs.market.mockResolvedValue(marketSnapshot());

    renderTab(WITH_DESIGN);

    const shown = await screen.findByRole("complementary", { name: "Similar Etsy Listings" });
    expect(shown).toBeVisible();
    expect(fieldset()).toBeVisible();
    expect(fieldset()).not.toContainElement(shown);
  });

  it("keeps the seller's place in the fields when the panel appears", async () => {
    await followingARun();
    const title = screen.getByLabelText("Title");
    title.focus();

    runs.emit(stepEvent("market", "active"));

    expect(panel()).toBeVisible();
    expect(screen.getByLabelText("Title")).toBe(title);
    expect(title).toHaveFocus();
  });

  it("shows research as the run does it, and what it found", async () => {
    await followingARun();

    runs.emit(stepEvent("market", "active"), queriesEvent(MARKET_QUERIES));

    expect(panel()).toHaveTextContent("Searching Etsy for “retro sunset hiking shirt”");

    runs.emit(marketEvent(marketSnapshot({ found: 31 })), stepEvent("market", "done"));

    expect(panel()).toHaveTextContent("12 scored from 31 found");
  });

  it("ticks the phrases the pending suggestions use", async () => {
    runs.market.mockResolvedValue(marketSnapshot());
    runs.find.mockResolvedValue(aiRunSummary());
    const user = userEvent.setup();
    renderTab(WITH_DESIGN);
    const shown = await screen.findByRole("complementary", { name: "Similar Etsy Listings" });
    await user.click(within(shown).getByRole("tab", { name: "Phrases" }));
    expect(within(shown).queryByLabelText("In your suggestions")).toBeNull();

    await waitFor(() => expect(runs.streams).toHaveLength(1));
    const suggested = listingProposal();
    runs.emit(
      proposalEvent({
        ...suggested,
        proposal: { ...suggested.proposal, titles: ["Retro Hiking Shirt", "Title B", "Title C"] },
      }),
    );

    await waitFor(() =>
      expect(within(shown).getAllByLabelText("In your suggestions")).toHaveLength(1),
    );
    const [ticked] = within(shown).getAllByRole("listitem");
    expect(ticked).toHaveTextContent("retro hiking shirt");
    expect(ticked).toContainElement(within(shown).getByLabelText("In your suggestions"));
  });
});

/* Plan PR 7, spec R9: on a phone, Listing details opens with a summary of what AI Mode left
   waiting, and the market snapshot's listings (Related listings) open a sheet of their tags. */
describe("DetailsTab on a phone", () => {
  const READY: Partial<ListingDetail> = {
    design: { default: "designs/take-a-hike.png" },
    brief: "A relaxed hiking tee.",
  };

  beforeEach(() => onPhone());
  afterEach(() => vi.unstubAllGlobals());

  const summary = () => screen.getByRole("region", { name: "AI suggestions waiting" });
  const related = () => screen.getByRole("complementary", { name: "Related listings" });

  it("wraps the title over as many lines as it takes, still one line of text", () => {
    const { onUpdate } = renderTab(etsy({ title: "Take A Hike Tee" }));
    const title = screen.getByLabelText("Title");
    expect(title.tagName).toBe("TEXTAREA");
    expect(title).toHaveValue("Take A Hike Tee");
    // Return would start a second line, which an Etsy title cannot have.
    expect(fireEvent.keyDown(title, { key: "Enter" })).toBe(false);
    fireEvent.change(title, { target: { value: "Take A Hike\nTee" } });
    expect(onUpdate).toHaveBeenCalledWith({ etsy: { title: "Take A Hike Tee" } });
  });

  it("sums up exactly the fields a proposal leaves waiting", async () => {
    mockSeoReadiness();
    runs.cached.proposal = listingProposal({
      resolution: { title: "pending", tags: "accepted", lead: "pending" },
    });

    renderTab(READY);

    const card = await screen.findByRole("region", { name: "AI suggestions waiting" });
    expect(card).toHaveTextContent("2 suggestions waiting");
    const links = within(card).getAllByRole("button");
    expect(links.map((link) => link.textContent)).toEqual([
      "TitlePick 1 of 3",
      "Opening paragraphPick 1 of 3",
    ]);
  });

  it("starts each waiting field's link with its own icon in a purple tile", async () => {
    mockSeoReadiness();
    runs.cached.proposal = listingProposal({
      resolution: { title: "pending", tags: "pending", lead: "pending" },
    });

    renderTab(READY);

    const card = await screen.findByRole("region", { name: "AI suggestions waiting" });
    const icons = within(card)
      .getAllByRole("button")
      .map((link) => link.querySelector(".ai-row__icon")?.getAttribute("data-icon"));
    expect(icons).toEqual(["title", "tags", "lead"]);
    for (const tile of card.querySelectorAll(".ai-row__icon"))
      expect(tile.querySelector("svg")).not.toBeNull();
  });

  it("counts the suggested tags already picked", async () => {
    mockSeoReadiness();
    runs.cached.proposal = listingProposal({
      resolution: { title: "accepted", tags: "pending", lead: "accepted" },
    });

    renderTab({ ...READY, ...etsy({ tags: ["tag-0", "tag-1", "Gift"] }) });

    const card = await screen.findByRole("region", { name: "AI suggestions waiting" });
    expect(card).toHaveTextContent("1 suggestion waiting");
    expect(within(card).getByRole("button", { name: /Tags/ })).toHaveTextContent("2 of 20 picked");
  });

  it("shows no summary on the desktop", async () => {
    vi.unstubAllGlobals();
    mockSeoReadiness();
    runs.cached.proposal = listingProposal();

    renderTab(READY);

    await screen.findByRole("region", { name: "title AI suggestions" });
    expect(screen.queryByRole("region", { name: "AI suggestions waiting" })).toBeNull();
  });

  it("shows no summary once every suggestion is answered", async () => {
    mockSeoReadiness();
    runs.cached.proposal = listingProposal({
      resolution: { title: "accepted", tags: "dismissed", lead: "accepted" },
    });

    renderTab(READY);

    await waitFor(() => expect(runs.loadProposal).toHaveBeenCalled());
    expect(screen.queryByRole("region", { name: "AI suggestions waiting" })).toBeNull();
  });

  it("scrolls to the field a summary link names", async () => {
    mockSeoReadiness();
    runs.cached.proposal = listingProposal();
    const user = userEvent.setup();
    renderTab(READY);
    await screen.findByRole("region", { name: "AI suggestions waiting" });
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();

    await user.click(within(summary()).getByRole("button", { name: /Tags/ }));
    expect(scroll.mock.contexts).toEqual([
      screen.getByLabelText("Tags", { selector: "input" }).closest(".field"),
    ]);

    scroll.mockClear();
    await user.click(within(summary()).getByRole("button", { name: /Opening paragraph/ }));
    expect(scroll.mock.contexts).toEqual([
      screen.getByLabelText("Description Lead").closest(".field"),
    ]);
  });

  it("links to the related listings, with this listing's rank among them", async () => {
    mockSeoReadiness();
    runs.cached.proposal = listingProposal();
    runs.market.mockResolvedValue(marketSnapshot({ edit: { 2: { own_shop: true } } }));
    const user = userEvent.setup();
    renderTab(READY);
    const card = await screen.findByRole("region", { name: "AI suggestions waiting" });
    const link = await within(card).findByRole("button", { name: /Related listings/ });
    expect(link).toHaveTextContent("12 on Etsy compared · you rank #2");
    const scroll = vi.mocked(Element.prototype.scrollIntoView);
    scroll.mockClear();

    await user.click(link);

    expect(scroll.mock.contexts).toEqual([related()]);
  });

  it("opens a related listing's tags in a sheet, marking the ones this listing shares", async () => {
    runs.market.mockResolvedValue(
      marketSnapshot({ edit: { 1: { tags: ["hiking shirt", "Gift", "retro sunset"] } } }),
    );
    const user = userEvent.setup();
    renderTab(READY);
    const panel = await screen.findByRole("complementary", { name: "Related listings" });

    await user.click(within(panel).getByText("Retro Sunset Hiking Shirt 1"));

    const sheet = screen.getByRole("dialog", { name: "#1 on Etsy" });
    expect(sheet).toHaveTextContent("Retro Sunset Hiking Shirt 1");
    expect(sheet).toHaveTextContent("1 shared with yours");
    expect(within(sheet).getByText("Gift").closest(".chip")).toHaveClass("chip--on");
    expect(within(sheet).getByRole("button", { name: "Add hiking shirt" })).toBeEnabled();
    expect(within(sheet).getByRole("button", { name: "Add retro sunset" })).toBeEnabled();
    expect(within(sheet).queryByRole("button", { name: "Add Gift" })).toBeNull();
  });

  it("adds a related listing's tag through the tags field, and counts it as shared", async () => {
    runs.market.mockResolvedValue(marketSnapshot());
    const user = userEvent.setup();
    const onUpdate = vi.fn();
    const props = { onUpdate, onFlush: vi.fn() };
    const { rerender } = render(<DetailsTab detail={detail(READY)} {...props} />);
    const panel = await screen.findByRole("complementary", { name: "Related listings" });
    await user.click(within(panel).getByText("Retro Sunset Hiking Shirt 1"));
    const sheet = screen.getByRole("dialog", { name: "#1 on Etsy" });
    expect(sheet).toHaveTextContent("0 shared with yours");

    await user.click(within(sheet).getByRole("button", { name: "Add hiking shirt" }));

    expect(onUpdate).toHaveBeenCalledWith({
      etsy: { tags: ["Botanical", "Gift", "hiking shirt"] },
    });
    rerender(
      <DetailsTab
        detail={detail({ ...READY, ...etsy({ tags: ["Botanical", "Gift", "hiking shirt"] }) })}
        {...props}
      />,
    );
    expect(sheet).toHaveTextContent("1 shared with yours");
    expect(within(sheet).queryByRole("button", { name: "Add hiking shirt" })).toBeNull();
  });

  it("refuses a tag past Etsy's limits: 13 tags, 20 characters each", async () => {
    runs.market.mockResolvedValue(
      marketSnapshot({ edit: { 1: { tags: ["hiking shirt", "a tag of twenty-one c"] } } }),
    );
    const user = userEvent.setup();
    const thirteen = Array.from({ length: 13 }, (_, i) => `tag ${i}`);
    renderTab({ ...READY, ...etsy({ tags: thirteen }) });
    const panel = await screen.findByRole("complementary", { name: "Related listings" });
    await user.click(within(panel).getByText("Retro Sunset Hiking Shirt 1"));
    const sheet = screen.getByRole("dialog", { name: "#1 on Etsy" });

    expect(within(sheet).getByRole("button", { name: "Add hiking shirt" })).toBeDisabled();
    expect(within(sheet).getByRole("button", { name: "Add a tag of twenty-one c" })).toBeDisabled();
    expect(sheet).toHaveTextContent("You have 13 tags: remove one to add another.");
  });

  it("refuses a tag longer than 20 characters even with room", async () => {
    runs.market.mockResolvedValue(
      marketSnapshot({ edit: { 1: { tags: ["a tag of twenty-one c"] } } }),
    );
    const user = userEvent.setup();
    renderTab(READY);
    const panel = await screen.findByRole("complementary", { name: "Related listings" });
    await user.click(within(panel).getByText("Retro Sunset Hiking Shirt 1"));

    const add = screen.getByRole("button", { name: "Add a tag of twenty-one c" });
    expect(add).toBeDisabled();
    expect(add).toHaveAttribute("title", "Etsy allows 20 characters in a tag");
  });

  it("shows the search under way, an empty search and a failed one", async () => {
    runs.find.mockResolvedValue(aiRunSummary());
    renderTab(READY);
    await waitFor(() => expect(runs.streams).toHaveLength(1));

    runs.emit(stepEvent("market", "active"), queriesEvent(MARKET_QUERIES));
    expect(related()).toHaveTextContent("Searching Etsy for “retro sunset hiking shirt”");

    runs.emit(
      marketEvent(marketSnapshot({ scored: 0, listings: [] })),
      stepEvent("market", "done"),
    );
    expect(related()).toHaveTextContent("No comparable listings found");
  });

  it("says when the market search failed", () => {
    render(
      <MarketListingsPanel
        state={{ kind: "failed", reason: "Etsy is down" }}
        proposal={null}
        tags={null}
      />,
    );

    expect(related()).toHaveTextContent("Etsy market search failed");
    expect(related()).toHaveTextContent("Etsy is down. Nothing changed.");
  });

  it("keeps a listing template without AI Mode or related listings", () => {
    mockSections(false);
    render(
      <DetailsTabView
        kind="listing-template"
        detail={detail()}
        onUpdate={vi.fn()}
        onFlush={vi.fn()}
      />,
    );

    expect(screen.queryByRole("region", { name: "AI suggestions waiting" })).toBeNull();
    expect(screen.queryByRole("complementary", { name: "Related listings" })).toBeNull();
    expect(screen.queryByRole("button", { name: /AI Mode/ })).toBeNull();
  });
});
