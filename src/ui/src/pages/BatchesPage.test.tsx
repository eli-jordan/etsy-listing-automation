import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import * as batchesApi from "../api/batches";
import type { BatchIndexEntry } from "../api/batches";
import { onPhone } from "../test/touch";
import { BatchesPage } from "./BatchesPage";

const TODAY = new Date();
const at = (daysAgo: number, hours = 11, minutes = 42) => {
  const when = new Date(TODAY);
  when.setDate(when.getDate() - daysAgo);
  when.setHours(hours, minutes, 0, 0);
  return when.toISOString();
};

function entry(over: Partial<BatchIndexEntry> & { id: string }): BatchIndexEntry {
  return {
    kind: "batch",
    label: over.id,
    listing_template: "heavyweight-tee",
    created_at: at(20),
    status: "in_review",
    designs: 0,
    listings: 0,
    drafted: 0,
    reviewed: 0,
    undrafted: 0,
    failures: 0,
    expires_at: null,
    ...over,
  };
}

/** One entry per status, as the `d-table-styled` frame has them. */
const ENTRIES: BatchIndexEntry[] = [
  entry({
    id: "s1",
    kind: "staging",
    label: "Winter staging",
    listing_template: "everyday-tee",
    status: "staging",
    designs: 9,
    created_at: at(1),
  }),
  entry({
    id: "b1",
    label: "Night hikes",
    status: "drafting",
    listings: 9,
    failures: 2,
    created_at: at(0),
  }),
  entry({ id: "b2", label: "Autumn trail drop", listing_template: "trail-hoodie", listings: 8 }),
  entry({
    id: "b3",
    label: "Spring restock",
    status: "stopped",
    listings: 6,
    failures: 1,
    pending_add: "a3",
  }),
  entry({
    id: "b4",
    label: "Summer basics",
    listing_template: "everyday-tee",
    status: "complete",
    listings: 6,
  }),
];

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderPage(url = "/batches") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/batches"
          element={
            <>
              <BatchesPage />
              <Where />
            </>
          }
        />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

function shown(): string[] {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0]?.textContent ?? "");
}

function rowFor(label: string): HTMLElement {
  const found = screen.getByText(label).closest("tr");
  if (found === null) throw new Error(`no row ${label}`);
  return found;
}

async function loaded(url?: string) {
  vi.spyOn(batchesApi, "listBatches").mockResolvedValue(ENTRIES);
  renderPage(url);
  await screen.findByText("Night hikes");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("BatchesPage", () => {
  it("lists every batch and staging session with status, template, size and date", async () => {
    await loaded();

    expect(screen.getByRole("heading", { name: "Batches" })).toBeInTheDocument();
    expect(screen.getByText("5 shown")).toBeInTheDocument();
    expect(shown()).toEqual([
      "Winter staging",
      "Night hikes",
      "Autumn trail drop",
      "Spring restock",
      "Summer basics",
    ]);

    const staging = within(rowFor("Winter staging"));
    expect(staging.getByText("Staging")).toBeInTheDocument();
    expect(staging.getByText("everyday-tee")).toBeInTheDocument();
    expect(staging.getByText("9 staged")).toBeInTheDocument();
    expect(staging.getByText("Yesterday")).toBeInTheDocument();

    const drafting = within(rowFor("Night hikes"));
    expect(drafting.getByText("Drafting")).toBeInTheDocument();
    expect(drafting.getByText("2 need retry")).toBeInTheDocument();
    expect(drafting.getByText("9")).toBeInTheDocument();
    expect(drafting.getByText("Today 11:42")).toBeInTheDocument();

    expect(within(rowFor("Spring restock")).getByText("1 needs retry")).toBeInTheDocument();
    expect(within(rowFor("Summer basics")).queryByText(/retry/)).toBeNull();
  });

  it("opens New batch from the head", async () => {
    await loaded();

    expect(screen.getByRole("link", { name: "+ New batch" })).toHaveAttribute(
      "href",
      "/batches/new",
    );
  });

  it("opens a batch from its row or its name", async () => {
    await loaded();

    expect(screen.getByRole("link", { name: "Night hikes" })).toHaveAttribute(
      "href",
      "/batches/b1",
    );
    fireEvent.click(rowFor("Spring restock"));
    expect(screen.getByTestId("where")).toHaveTextContent("/batches/b3");
  });

  it("opens staging from a staging row and from its Continue staging", async () => {
    await loaded();

    expect(screen.getByRole("link", { name: "Winter staging" })).toHaveAttribute(
      "href",
      "/batches/staging/s1",
    );
    expect(screen.getByRole("link", { name: "Continue staging" })).toHaveAttribute(
      "href",
      "/batches/staging/s1",
    );
  });

  it("offers Add designs on each batch, reopening an unfinished add", async () => {
    await loaded();

    const addTo = (label: string) =>
      within(rowFor(label)).getByRole("link", { name: "+ Add designs" });
    expect(addTo("Autumn trail drop")).toHaveAttribute("href", "/batches/b2/add");
    expect(addTo("Spring restock")).toHaveAttribute("href", "/batches/staging/a3");
    expect(within(rowFor("Winter staging")).queryByText(/Add designs/)).toBeNull();

    fireEvent.click(addTo("Spring restock"));
    expect(screen.getByTestId("where")).toHaveTextContent("/batches/staging/a3");
  });

  it("searches label and template name, ignoring case", async () => {
    await loaded();
    const search = screen.getByPlaceholderText("Search batches…");

    fireEvent.change(search, { target: { value: "TRAIL" } });
    expect(shown()).toEqual(["Autumn trail drop"]);

    fireEvent.change(search, { target: { value: "Everyday" } });
    expect(shown()).toEqual(["Winter staging", "Summer basics"]);
    expect(screen.getByText("2 shown")).toBeInTheDocument();
  });

  it.each([
    ["Staging", ["Winter staging"]],
    ["Drafting", ["Night hikes"]],
    ["Stopped", ["Spring restock"]],
    ["In review", ["Autumn trail drop"]],
    ["Complete", ["Summer basics"]],
  ])("filters to %s", async (status, labels) => {
    await loaded();

    const select = screen.getByLabelText("Status");
    fireEvent.change(select, {
      target: {
        value: within(select).getByRole("option", { name: status }).getAttribute("value"),
      },
    });
    expect(shown()).toEqual(labels);
  });

  it("filters to a template and keeps it in the address", async () => {
    await loaded();

    const select = screen.getByLabelText("Template");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Any", "everyday-tee", "heavyweight-tee", "trail-hoodie"]);
    fireEvent.change(select, { target: { value: "everyday-tee" } });
    expect(shown()).toEqual(["Winter staging", "Summer basics"]);
    expect(screen.getByTestId("where")).toHaveTextContent("/batches?template=everyday-tee");

    fireEvent.change(select, { target: { value: "" } });
    expect(shown()).toHaveLength(5);
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/batches$/);
  });

  it("opens filtered to ?template= (acceptance 8)", async () => {
    await loaded("/batches?template=heavyweight-tee");

    expect(screen.getByLabelText("Template")).toHaveValue("heavyweight-tee");
    expect(shown()).toEqual(["Night hikes", "Spring restock"]);
  });

  it("combines search, status and template", async () => {
    await loaded("/batches?template=heavyweight-tee");

    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "stopped" } });
    expect(shown()).toEqual(["Spring restock"]);

    fireEvent.change(screen.getByPlaceholderText("Search batches…"), {
      target: { value: "night" },
    });
    expect(screen.queryAllByRole("row")).toHaveLength(0);
    expect(screen.getByText("No batches match.")).toBeInTheDocument();
  });

  it("says there are no batches yet, offering New batch", async () => {
    vi.spyOn(batchesApi, "listBatches").mockResolvedValue([]);
    renderPage();

    expect(await screen.findByText("No batches yet")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByPlaceholderText("Search batches…")).toBeNull();
    expect(screen.getAllByRole("link", { name: /New batch/ })[0]).toHaveAttribute(
      "href",
      "/batches/new",
    );
  });

  it("says when the batches cannot be loaded", async () => {
    vi.spyOn(batchesApi, "listBatches").mockRejectedValue(new Error("500"));
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent("Batches could not be loaded.");
    expect(screen.queryByText("No batches yet")).toBeNull();
  });
});

describe("BatchesPage on a phone", () => {
  async function loadedOnPhone(url?: string) {
    onPhone();
    vi.spyOn(batchesApi, "listBatches").mockResolvedValue(ENTRIES);
    renderPage(url);
    await screen.findByText("Winter staging");
  }

  function phoneRows(): string[] {
    const list = screen.getByRole("list", { name: "Batches" });
    return within(list)
      .getAllByRole("listitem")
      .map((item) => item.querySelector(".m-row__name")?.textContent ?? "");
  }

  it("stacks each batch with its status, failures, template, size and date", async () => {
    await loadedOnPhone();

    expect(screen.queryByRole("table")).toBeNull();
    const staging = screen.getByRole("link", { name: /Winter staging/ });
    expect(staging).toHaveAttribute("href", "/batches/staging/s1");
    expect(staging).toHaveTextContent("Staging");
    expect(staging).toHaveTextContent("everyday-tee · 9 staged · Yesterday");

    const drafting = screen.getByRole("link", { name: /Night hikes/ });
    expect(drafting).toHaveAttribute("href", "/batches/b1");
    expect(drafting).toHaveTextContent("2 need retry");
    expect(drafting).toHaveTextContent("heavyweight-tee · 9 listings · Today 11:42");
  });

  it("filters by status chips, counting only the statuses some batch has", async () => {
    await loadedOnPhone();

    const chips = within(screen.getByRole("radiogroup", { name: "Status" }));
    expect(chips.getAllByRole("radio").map((chip) => chip.textContent)).toEqual([
      "All5",
      "Staging1",
      "Drafting1",
      "Stopped1",
      "In review1",
      "Complete1",
    ]);
    expect(chips.getByRole("radio", { name: /All/ })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(chips.getByRole("radio", { name: /Stopped/ }));
    expect(phoneRows()).toEqual(["Spring restock"]);
    expect(chips.getByRole("radio", { name: /Stopped/ })).toHaveAttribute("aria-checked", "true");
  });

  it("has no Template filter, and shows a ?template= link as a chip that clears", async () => {
    await loadedOnPhone("/batches?template=everyday-tee");

    expect(screen.queryByLabelText("Template")).toBeNull();
    expect(phoneRows()).toEqual(["Winter staging", "Summer basics"]);
    const chips = within(screen.getByRole("radiogroup", { name: "Status" }));
    expect(chips.getByRole("radio", { name: /All/ })).toHaveTextContent("All2");

    fireEvent.click(screen.getByRole("button", { name: "Clear template everyday-tee" }));
    expect(phoneRows()).toHaveLength(5);
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/batches$/);
    expect(screen.queryByRole("button", { name: /Clear template/ })).toBeNull();
  });

  it("puts New batch on the round + button, not in the head", async () => {
    await loadedOnPhone();

    expect(screen.queryByRole("link", { name: "+ New batch" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New batch" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/batches/new");
  });

  it("has no Add designs on a row", async () => {
    await loadedOnPhone();

    expect(screen.queryByText(/Add designs/)).toBeNull();
  });
});
