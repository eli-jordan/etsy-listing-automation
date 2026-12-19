import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLocation } from "react-router-dom";
import * as batchesApi from "../api/batches";
import { fakeApi } from "../test/api";
import { stagingRefusal } from "../test/batches";
import type { ListingTemplateSummary } from "../types";
import { ListingTemplatesPage } from "./ListingTemplatesPage";
import { renderAt } from "../test/router";
import { onPhone, swipeCardOpen } from "../test/touch";

function card(over: Partial<ListingTemplateSummary> & { name: string }): ListingTemplateSummary {
  return {
    garment: "Comfort Colors 1717",
    colour_count: 5,
    pricing_plan_name: "standard-nok",
    media: [
      { template: "flat-lay-01", colour: "black" },
      "./assets/shots/back.png",
      "common-media/size-guide.png",
      { template: "flat-lay-01", colour: "ivory" },
    ],
    batch_count: 0,
    ...over,
  };
}

function renderPage() {
  return renderAt("/listing-templates", {
    "/listing-templates": <ListingTemplatesPage />,
  });
}

function cardFor(name: string): HTMLElement {
  const found = screen.getByText(name).closest("article");
  if (found === null) throw new Error(`no card for ${name}`);
  return found;
}

let server: ReturnType<typeof fakeApi>;

afterEach(() => vi.restoreAllMocks());

describe("ListingTemplatesPage", () => {
  it("shows a card per template with what it holds (UI doc §2)", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee" }),
      card({ name: "trail-hoodie", colour_count: 1, pricing_plan_name: null, batch_count: 2 }),
    ]);
    renderPage();

    await screen.findByText("heavyweight-tee");
    expect(screen.getByText("2 templates")).toBeInTheDocument();
    const first = within(cardFor("heavyweight-tee"));
    expect(first.getByText("Comfort Colors 1717 · 5 colours · standard-nok")).toBeInTheDocument();
    expect(first.getByText("4 gallery images · No batches yet")).toBeInTheDocument();
    const second = within(cardFor("trail-hoodie"));
    expect(
      second.getByText("Comfort Colors 1717 · 1 colour · Prices set per size"),
    ).toBeInTheDocument();
    expect(second.getByText(/4 gallery images/)).toHaveTextContent(
      "4 gallery images · Used by 2 batches",
    );
  });

  it("draws the first three gallery entries, the template's own files from its directory", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee" }),
    ]);
    const { container } = renderPage();
    await screen.findByText("heavyweight-tee");

    const sources = [...container.querySelectorAll(".bc-card__gallery img")].map((img) =>
      img.getAttribute("src"),
    );
    expect(sources).toEqual([
      "/api/files/templates/flat-lay-01/black?thumbnail=1",
      "/api/files/listing-templates/heavyweight-tee/assets%2Fshots%2Fback.png?thumbnail=1",
      "/api/files/common-media/shop/size-guide.png?thumbnail=1",
    ]);
  });

  it("fans the gallery as a stack of prints, counting what is in it", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee" }),
      card({ name: "with-video", media: ["common-media/size-guide.mp4", "./a.png"] }),
      card({ name: "single-shot", media: ["./a.png"] }),
    ]);
    renderPage();
    await screen.findByText("heavyweight-tee");

    const full = within(cardFor("heavyweight-tee"));
    expect(full.getByText("4 items")).toBeInTheDocument();
    expect(full.queryByLabelText("Video")).toBeNull();
    const video = cardFor("with-video");
    expect(within(video).getByLabelText("Video")).toBeInTheDocument();
    // Drawn from the clip itself: a video has no thumbnail to ask for.
    expect(video.querySelector(".bc-deck__print video")?.getAttribute("src")).toMatch(
      /size-guide.mp4/,
    );
    // One picture is one print: nothing fanned, nothing to count.
    const single = cardFor("single-shot");
    expect(single.querySelectorAll(".bc-deck__print")).toHaveLength(1);
    expect(within(single).queryByText(/items?$/)).toBeNull();
  });

  it("says so when a template has no gallery images", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "bare", media: [] }),
    ]);
    renderPage();

    expect(await screen.findByText("No gallery images")).toBeInTheDocument();
  });

  it("starts a batch from a card with its template chosen, and has no New batch of its own", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee" }),
    ]);
    renderPage();
    await screen.findByText("heavyweight-tee");

    expect(screen.getByRole("link", { name: "Start batch" })).toHaveAttribute(
      "href",
      "/batches/new?template=heavyweight-tee",
    );
    // The Batches page holds New batch now (batches section spec, Listing Templates page).
    expect(screen.queryByRole("link", { name: /New batch/ })).toBeNull();
  });

  it("links Used by N batches to the Batches page filtered to that template (acceptance 8)", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "trail hoodie", batch_count: 2 }),
    ]);
    renderPage();

    expect(await screen.findByRole("link", { name: "Used by 2 batches" })).toHaveAttribute(
      "href",
      "/batches?template=trail%20hoodie",
    );
  });

  it("lists no recent batches, which live on the Batches page (acceptance 7)", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee", batch_count: 1 }),
    ]);
    renderPage();
    await screen.findByText("heavyweight-tee");

    expect(screen.queryByRole("heading", { name: "Recent batches" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(server.taken.map((request) => request.path)).not.toContain("/api/batches");
  });

  it("deletes a template only once confirmed, and the card goes", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee" }),
      card({ name: "everyday-tee" }),
    ]);
    server.on("DELETE", "/api/listing-templates/{name}", () => new Response(null, { status: 204 }));
    const deletes = () => server.taken.filter((request) => request.method === "DELETE");
    renderPage();
    await screen.findByText("heavyweight-tee");

    fireEvent.click(screen.getByRole("button", { name: "Delete heavyweight-tee" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(deletes()).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: "Delete heavyweight-tee" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Delete heavyweight-tee\?/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("heavyweight-tee")).not.toBeInTheDocument());
    expect(deletes().map((request) => request.path)).toEqual([
      "/api/listing-templates/heavyweight-tee",
    ]);
    expect(screen.getByText("everyday-tee")).toBeInTheDocument();
    expect(screen.getByText("1 template")).toBeInTheDocument();
  });

  it("says a failed delete, keeping the card", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee" }),
    ]);
    server.on("DELETE", "/api/listing-templates/{name}", () => new Response(null, { status: 500 }));
    renderPage();
    await screen.findByText("heavyweight-tee");

    fireEvent.click(screen.getByRole("button", { name: "Delete heavyweight-tee" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("Could not delete heavyweight-tee")).toBeInTheDocument();
    expect(screen.getByText("heavyweight-tee")).toBeInTheDocument();
  });

  it("explains how a template is made, however many there are", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => []);
    renderPage();

    expect(await screen.findByText("0 templates")).toBeInTheDocument();
    expect(
      screen.getByText(/open a finished listing and choose Create listing template/),
    ).toBeInTheDocument();
  });

  it("says so when the templates cannot be loaded", async () => {
    fakeApi().on("GET", "/api/listing-templates", () => new Response(null, { status: 500 }));
    renderPage();

    expect(await screen.findByText("Could not load listing templates")).toBeInTheDocument();
  });

  it("edits and clones from the card, the only places those actions live (UI doc §2)", async () => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee" }),
    ]);
    renderPage();
    await screen.findByText("heavyweight-tee");

    expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute(
      "href",
      "/listing-templates/heavyweight-tee",
    );
    // Clone opens the same *name it* state Save as does (UI doc §1).
    expect(screen.getByRole("link", { name: "Clone heavyweight-tee" })).toHaveAttribute(
      "href",
      "/listing-templates/new?from_template=heavyweight-tee",
    );
  });
});

describe("a listing-template card as a drop target (UI doc §2)", () => {
  function pngs(count: number): File[] {
    return Array.from(
      { length: count },
      (_, i) => new File(["png"], `design-${i}.png`, { type: "image/png" }),
    );
  }

  function transfer(files: File[]) {
    return {
      files,
      items: files.map((f) => ({ kind: "file", type: f.type })),
      types: ["Files"],
    };
  }

  function renderRoutes() {
    return renderAt("/listing-templates", {
      "/listing-templates": <ListingTemplatesPage />,
      "/batches/staging/:id": <p>staging review</p>,
      "/batches/new": <RefusalProbe />,
    });
  }

  beforeEach(() => {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee" }),
      card({ name: "trail-hoodie" }),
    ]);
  });

  it("says what a drop will do only while files are over it", async () => {
    renderRoutes();
    await screen.findByText("heavyweight-tee");
    const target = cardFor("heavyweight-tee");

    fireEvent.dragEnter(target, { dataTransfer: transfer(pngs(14)) });

    expect(within(target).getByText("Drop to stage 14 PNGs")).toBeInTheDocument();
    expect(within(target).getByText(/with heavyweight-tee/)).toBeInTheDocument();
    expect(within(cardFor("trail-hoodie")).queryByText(/Drop to stage/)).not.toBeInTheDocument();

    fireEvent.dragLeave(target, { dataTransfer: transfer(pngs(14)) });
    expect(within(target).queryByText(/Drop to stage/)).not.toBeInTheDocument();
  });

  it("keeps the drop overlay while the drag moves onto something inside the card", async () => {
    renderRoutes();
    await screen.findByText("heavyweight-tee");
    const target = cardFor("heavyweight-tee");
    const inside = within(target).getByText("heavyweight-tee");

    fireEvent.dragEnter(target, { dataTransfer: transfer(pngs(2)) });
    fireEvent.dragEnter(inside, { dataTransfer: transfer(pngs(2)) });
    fireEvent.dragLeave(target, { dataTransfer: transfer(pngs(2)) });
    expect(within(target).getByText("Drop to stage 2 PNGs")).toBeInTheDocument();

    fireEvent.dragLeave(inside, { dataTransfer: transfer(pngs(2)) });
    expect(within(target).queryByText(/Drop to stage/)).not.toBeInTheDocument();
  });

  it("names a ZIP being dragged as a ZIP (batch plan PR 7)", async () => {
    renderRoutes();
    await screen.findByText("heavyweight-tee");
    const target = cardFor("heavyweight-tee");
    const zip = new File(["PK"], "kittl-export.zip", { type: "application/zip" });

    fireEvent.dragEnter(target, { dataTransfer: transfer([zip]) });

    expect(within(target).getByText("Drop to stage a ZIP")).toBeInTheDocument();
  });

  it("posts a drop straight to staging with that template, skipping New batch", async () => {
    const stage = vi
      .spyOn(batchesApi, "stageDesigns")
      .mockResolvedValue({ id: "s1" } as batchesApi.StagingDetail);
    renderRoutes();
    await screen.findByText("heavyweight-tee");
    const files = pngs(2);

    fireEvent.drop(cardFor("trail-hoodie"), { dataTransfer: transfer(files) });

    expect(await screen.findByText("staging review")).toBeInTheDocument();
    expect(stage).toHaveBeenCalledWith("trail-hoodie", files);
  });

  it("lands a refused drop on New batch with the template chosen and the refusal shown", async () => {
    fakeApi().on("POST", "/api/staging", () =>
      stagingRefusal(
        "26 designs is more than one batch takes.",
        "Split them into two batches of at most 25.",
      ),
    );
    renderRoutes();
    await screen.findByText("heavyweight-tee");

    fireEvent.drop(cardFor("heavyweight-tee"), { dataTransfer: transfer(pngs(26)) });

    expect(await screen.findByText("template=heavyweight-tee")).toBeInTheDocument();
    expect(
      screen.getByText("refused: 26 designs is more than one batch takes."),
    ).toBeInTheDocument();
  });
});

describe("ListingTemplatesPage on a phone (phone editor plan PR 8, spec R12)", () => {
  beforeEach(() => onPhone());
  afterEach(() => vi.unstubAllGlobals());

  function renderPhone() {
    server = fakeApi().on("GET", "/api/listing-templates", () => [
      card({ name: "heavyweight-tee", batch_count: 26 }),
      card({ name: "trail-hoodie" }),
    ]);
    server.on("DELETE", "/api/listing-templates/{name}", () => new Response(null, { status: 204 }));
    return renderAt("/listing-templates", {
      "/listing-templates": <ListingTemplatesPage />,
      "/listing-templates/:name": <p>template editor</p>,
      "/listing-templates/new": <p>new template</p>,
    });
  }

  async function phoneCard(name: string) {
    const list = await screen.findByRole("list", { name: "Listing templates" });
    const found = within(list)
      .getAllByRole("listitem")
      .find((item) => within(item).queryByText(name) !== null);
    if (found === undefined) throw new Error(`no card for ${name}`);
    return found;
  }

  it("shows one card per template with what it holds and Start batch", async () => {
    renderPhone();

    const first = within(await phoneCard("heavyweight-tee"));
    expect(first.getByText("Comfort Colors 1717 · 5 colours · standard-nok")).toBeInTheDocument();
    expect(first.getByRole("link", { name: "Used by 26 batches" })).toHaveAttribute(
      "href",
      "/batches?template=heavyweight-tee",
    );
    expect(first.getByRole("link", { name: "Start batch" })).toHaveAttribute(
      "href",
      "/batches/new?template=heavyweight-tee",
    );
    expect(await phoneCard("trail-hoodie")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    expect(screen.getByText(/open a finished listing, tap ⋯ and choose/)).toBeInTheDocument();
  });

  it("opens the template in the editor on a tap", async () => {
    const { router } = renderPhone();

    fireEvent.click(
      within(await phoneCard("heavyweight-tee")).getByRole("link", {
        name: "Open heavyweight-tee",
      }),
    );

    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/listing-templates/heavyweight-tee"),
    );
  });

  it("holds Clone and Delete behind the card's ⋯", async () => {
    const { router } = renderPhone();

    fireEvent.click(
      within(await phoneCard("heavyweight-tee")).getByRole("button", {
        name: "More actions",
      }),
    );
    const sheet = within(screen.getByRole("dialog", { name: "heavyweight-tee" }));
    expect(sheet.getByRole("button", { name: "Delete" })).toBeInTheDocument();
    fireEvent.click(sheet.getByRole("button", { name: "Clone" }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/listing-templates/new"));
    expect(router.state.location.search).toBe("?from_template=heavyweight-tee");
  });

  it("opens the card's ⋯ menu just under that ⋯, as every ⋯ menu looks", async () => {
    vi.stubGlobal("innerWidth", 390);
    vi.stubGlobal("innerHeight", 844);
    renderPhone();
    const more = within(await phoneCard("heavyweight-tee")).getByRole("button", {
      name: "More actions",
    });
    vi.spyOn(more, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 326, y: 400, width: 44, height: 44 }),
    );

    fireEvent.click(more);

    const menu = screen
      .getByRole("dialog", { name: "heavyweight-tee" })
      .querySelector(".head-more-sheet");
    expect(menu).toHaveStyle({ marginTop: "450px", marginRight: "20px" });
  });

  it("deletes from ⋯ once confirmed, and the card goes", async () => {
    renderPhone();

    fireEvent.click(
      within(await phoneCard("heavyweight-tee")).getByRole("button", {
        name: "More actions",
      }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "heavyweight-tee" })).getByRole("button", {
        name: "Delete",
      }),
    );
    const confirm = screen.getByRole("dialog", { name: /Delete heavyweight-tee\?/ });
    fireEvent.click(within(confirm).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(screen.queryByText("heavyweight-tee")).toBeNull());
    expect(await phoneCard("trail-hoodie")).toBeInTheDocument();
  });

  it("swipes a card to Clone and Delete", async () => {
    renderPhone();
    const item = await phoneCard("trail-hoodie");

    swipeCardOpen(item);

    expect(within(item).getByRole("button", { name: "Clone" })).toBeInTheDocument();
    fireEvent.click(within(item).getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("dialog", { name: /Delete trail-hoodie\?/ })).toBeInTheDocument();
  });
});

function RefusalProbe() {
  const location = useLocation();
  const refused = (location.state as { refused?: { message: string } } | null)?.refused;
  return (
    <>
      <p>{location.search.slice(1)}</p>
      <p>refused: {refused?.message}</p>
    </>
  );
}
