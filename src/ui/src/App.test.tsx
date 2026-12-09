import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CalibratorPage } from "./App";
import * as calibrator from "./api/calibrator";
import { AUTOSAVE_DEBOUNCE_MS } from "./hooks/writeLoop";
import { calibratorServer, summary } from "./test/calibratorServer";
import { controlledClock } from "./test/clock";
import { deferred } from "./test/helpers";
import { PHOTO_WARP } from "./test/marigold";
import type {
  ColourMatrixTemplate,
  MultipleTemplate,
  PhotoWarpTemplate,
  TemplateConfigState,
  TemplateSummary,
} from "./types";

const COLOUR_MATRIX: PhotoWarpTemplate<ColourMatrixTemplate> = {
  kind: "colour-matrix",
  labels: [],
  bounding_box: [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ],
  renderer: PHOTO_WARP,
};

const MULTIPLE: PhotoWarpTemplate<MultipleTemplate> = {
  kind: "multiple",
  labels: [],
  colour_coverage: "exact",
  placements: [],
  renderer: PHOTO_WARP,
};

/** The calibrator server with these templates in its catalog, each with
 * `config` on disk -- or none, a folder with no template.yaml. */
function serving(templates: TemplateSummary[], config: TemplateConfigState | null = COLOUR_MATRIX) {
  const server = calibratorServer(templates);
  for (const { name } of templates)
    if (config) server.disk.set(name, { config, revision: "sha256:read" });
  return server;
}

/** How many times the page asked for `path`. */
function asked(server: ReturnType<typeof calibratorServer>, request: string) {
  return server.log().filter((line) => line === request).length;
}

/** Picks a template the way the user does now -- by clicking its rail row. */
function selectTemplate(name: string): void {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(name) }));
}

/** The header repeats what the rail row already says, so header assertions
 * have to be scoped or they match twice. */
function header() {
  return within(screen.getByRole("banner"));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("App", () => {
  it("loads templates and renders the colour-matrix editor for the selected one", async () => {
    serving([summary({ name: "flat-lay-01" })]);
    render(<CalibratorPage />);

    await waitFor(() => expect(screen.getByText("Loading preview…")).toBeInTheDocument());
  });

  it("names the open template in the header, beside the title", async () => {
    serving([summary({ name: "flat-lay-01" })]);
    render(<CalibratorPage />);

    await waitFor(() => expect(header().getByText("flat-lay-01")).toBeInTheDocument());
    expect(screen.getByRole("heading", { name: "Mockup Templates" })).toBeInTheDocument();
  });

  it("shows the open template's calibration state and contents in the header", async () => {
    serving([summary({ name: "tote", kind: "multiple", colours: ["black", "moss"] })], MULTIPLE);
    render(<CalibratorPage />);

    await waitFor(() => expect(header().getByText("calibrated")).toBeInTheDocument());
    expect(header().getByText("Multiple · 0 placements")).toBeInTheDocument();
  });

  it("shows the template file's saved time on initial load", async () => {
    serving([summary({ name: "flat-lay-01" })]);
    render(<CalibratorPage />);

    await waitFor(() => expect(screen.getByText(/^Saved /)).toBeInTheDocument());
    expect(document.querySelector(".page-head__saved .page-head__dot")).toBeInTheDocument();
  });

  it("shows why an unfinished template is unfinished, in the header", async () => {
    const tote = summary({
      name: "tote",
      kind: "multiple",
      colours: [],
      status: "needs-calibration",
      status_reason: "no boxes",
    });
    serving([tote], MULTIPLE);
    render(<CalibratorPage />);

    await waitFor(() => expect(header().getByText("no boxes")).toBeInTheDocument());
  });

  it("switches editor when a multiple-kind template is picked from the rail", async () => {
    const server = serving([
      summary({ name: "flat-lay-01" }),
      summary({ name: "colour-chart-01", kind: "multiple", colours: [] }),
    ]);
    server.disk.set("colour-chart-01", { config: MULTIPLE, revision: "sha256:read" });
    render(<CalibratorPage />);
    await screen.findByText("Loading preview…");

    selectTemplate("colour-chart-01");
    // "Show all design boxes" is the multiple editor's toggle, and only its own --
    // a colour set says "Show design box".
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Show all design boxes" })).toBeInTheDocument(),
    );
  });

  it("replaces the workspace with the kind picker when a template has no config", async () => {
    const brandNew = summary({
      name: "brand-new",
      kind: null,
      colours: [],
      has_config: false,
      status: "needs-calibration",
      status_reason: "no kind set",
    });
    serving([brandNew], null);
    render(<CalibratorPage />);

    await waitFor(() =>
      expect(screen.getByText("What kind of template is this?")).toBeInTheDocument(),
    );
    // A takeover, not a panel: nothing else may be touched until it is answered.
    expect(screen.queryByLabelText("Test design")).not.toBeInTheDocument();
  });

  it("says where templates come from when there are none", async () => {
    // The calibrator no longer creates them: a template is a folder in the
    // workspace, so the empty state points at the workspace.
    serving([]);
    render(<CalibratorPage />);
    await waitFor(() =>
      expect(screen.getByText(/add a folder of photos under mockup-templates/)).toBeInTheDocument(),
    );
  });

  it("reports a status message when the template list fails to load", async () => {
    serving([]).on("GET", "/api/templates", () => {
      throw new TypeError("network");
    });
    render(<CalibratorPage />);
    await waitFor(() => expect(screen.getByText("failed to load templates")).toBeInTheDocument());
  });

  it("autosaves an edited config and reports success without a save button", async () => {
    const server = serving([summary({ name: "flat-lay-01" })]);
    const write = deferred<undefined>();
    server.onPut = () => write.promise;
    const clock = controlledClock();

    render(<CalibratorPage />);
    const strength = await screen.findByLabelText("Wrinkle strength");
    fireEvent.change(strength, { target: { value: "75" } });

    await clock.advance(AUTOSAVE_DEBOUNCE_MS - 50);
    expect(server.puts).toHaveLength(0);
    await clock.advance(50);
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0]?.name).toBe("flat-lay-01");
    expect(server.puts[0]?.body.config).toMatchObject({
      renderer: {
        type: "photo-warp",
        config: expect.objectContaining({ displace: { enabled: false, strength: 0.75 } }),
      },
    });
    expect(screen.queryByText("Saved a moment ago")).not.toBeInTheDocument();

    write.resolve(undefined);
    expect(await screen.findByText("Saved a moment ago")).toBeInTheDocument();
    expect(document.querySelector(".page-head__saved .page-head__dot")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Save template/ })).not.toBeInTheDocument();
  });

  it("names the listings holding positions for the template, before and after a save", async () => {
    const server = serving([summary({ name: "flat-lay-01" })]);
    server.positioned = [
      { listing: "take-a-hike", placements: [] },
      { listing: "tote-bag", placements: ["back", "front"] },
    ];
    const write = deferred<undefined>();
    server.onPut = () => write.promise;
    const clock = controlledClock();

    render(<CalibratorPage />);
    const note = await screen.findByRole("note");
    expect(server.log()).toContain("GET /api/templates/flat-lay-01/positioned-listings");
    expect(note).toHaveTextContent(
      "2 listings hold their own position on this template: take-a-hike, tote-bag (back, front). " +
        "Changing the box does not move them; the next plan re-checks them against the position limits.",
    );

    fireEvent.change(await screen.findByLabelText("Wrinkle strength"), { target: { value: "75" } });
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);
    server.positioned = [{ listing: "take-a-hike", placements: [] }];
    write.resolve(undefined);
    expect(await screen.findByText("Saved a moment ago")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("note")).toHaveTextContent(
        "1 listing holds its own position on this template: take-a-hike. " +
          "Changing the box does not move it; the next plan re-checks it against the position limits.",
      ),
    );
  });

  it("says nothing about positions when no listing holds one", async () => {
    const server = serving([summary({ name: "flat-lay-01" })]);
    render(<CalibratorPage />);

    await screen.findByLabelText("Wrinkle strength");
    await waitFor(() =>
      expect(server.log()).toContain("GET /api/templates/flat-lay-01/positioned-listings"),
    );
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("offers a reload for a conflicting save, and only for one", async () => {
    const server = serving([summary({ name: "flat-lay-01" })]);
    server.onPut = () => Response.json({ detail: "boom" }, { status: 500 });
    const clock = controlledClock();

    render(<CalibratorPage />);
    const strength = await screen.findByLabelText("Wrinkle strength");
    fireEvent.change(strength, { target: { value: "75" } });
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);
    await waitFor(() =>
      expect(header().getByRole("status")).toHaveTextContent("could not save template.yaml"),
    );
    expect(screen.queryByRole("button", { name: "Reload template" })).not.toBeInTheDocument();

    server.onPut = () => Response.json({ detail: "stale" }, { status: 412 });
    fireEvent.change(strength, { target: { value: "50" } });
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);
    await waitFor(() =>
      expect(header().getByRole("status")).toHaveTextContent(
        "Template changed elsewhere. Reload before saving.",
      ),
    );
    await clock.user.click(screen.getByRole("button", { name: "Reload template" }));
    await waitFor(() => expect(asked(server, "GET /api/templates/flat-lay-01/config")).toBe(2));
    expect(await screen.findByText(/^Saved /)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reload template" })).not.toBeInTheDocument();
  });

  describe("racing refreshes", () => {
    it("ignores a template list that arrives after a newer one", async () => {
      // Two autosaves can fire listTemplates() calls in
      // quick succession. If the first resolves last -- entirely possible, they
      // are separate requests -- it puts the pre-assignment list back, and the
      // template silently reverts to "no kind set" in the UI while the file on
      // disk says otherwise. Under load this is what made the browser tests
      // intermittent.
      const stale = [summary({ name: "fresh", colours: ["black"] })];
      const newest = [summary({ name: "fresh", colours: ["black", "ivory", "moss"] })];
      const server = serving([summary({ name: "fresh", colours: ["black"] })]);
      const held = deferred<undefined>();
      let lists = 0;
      server.on("GET", "/api/templates", async () => {
        lists += 1;
        if (lists === 2) await held.promise; // first save: in flight, resolves last
        return [server.templates, stale][lists - 1] ?? newest;
      });
      const list = vi.spyOn(calibrator, "listTemplates");
      const clock = controlledClock();

      render(<CalibratorPage />);
      const strength = await screen.findByLabelText("Wrinkle strength");
      fireEvent.change(strength, { target: { value: "25" } });
      await clock.advance(AUTOSAVE_DEBOUNCE_MS); // refresh #2 -- hangs
      expect(server.puts).toHaveLength(1);
      fireEvent.change(strength, { target: { value: "50" } });
      await clock.advance(AUTOSAVE_DEBOUNCE_MS); // refresh #3 -- resolves now
      expect(server.puts).toHaveLength(2);
      await waitFor(() => expect(header().getByText(/3 colours/)).toBeInTheDocument());

      // The older refresh finally lands. It must be discarded, not applied.
      // `act` awaits the response itself so React flushes the update it would
      // make -- a bare microtask tick would let this pass without the guard.
      await act(async () => {
        held.resolve(undefined);
        await list.mock.results[1]?.value;
      });
      expect(header().getByText(/3 colours/)).toBeInTheDocument();
    });
  });

  it("keeps print realism Reset without a global header Reset", async () => {
    serving([summary({ name: "flat-lay-01" })]);
    render(<CalibratorPage />);
    await screen.findByLabelText("Wrinkle strength");
    expect(header().queryByRole("button", { name: "Reset" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset print realism" })).toBeInTheDocument();
  });
});

it("waits for the initial catalog before claiming the workspace is empty", async () => {
  const held = deferred<undefined>();
  serving([]).on("GET", "/api/templates", async () => {
    await held.promise;
    return [];
  });
  const list = vi.spyOn(calibrator, "listTemplates");
  render(<CalibratorPage />);
  expect(screen.getByText("Loading templates...")).toBeInTheDocument();
  expect(screen.queryByText(/No templates yet/)).not.toBeInTheDocument();
  await act(async () => {
    held.resolve(undefined);
    await list.mock.results[0]?.value;
  });
  expect(screen.getByText(/No templates yet/)).toBeInTheDocument();
});

it("keeps a newer template selection when an autosave catalog refresh arrives late", async () => {
  const clock = controlledClock();
  const server = serving([summary({ name: "first" }), summary({ name: "second" })]);
  const refresh = deferred<undefined>();
  const write = deferred<undefined>();
  let lists = 0;
  server.on("GET", "/api/templates", async () => {
    if (++lists > 1) await refresh.promise;
    return server.templates;
  });
  server.onPut = () => write.promise;
  const list = vi.spyOn(calibrator, "listTemplates");
  render(<CalibratorPage />);
  fireEvent.change(await screen.findByLabelText("Wrinkle strength"), { target: { value: "25" } });

  await clock.advance(AUTOSAVE_DEBOUNCE_MS);
  expect(server.puts).toHaveLength(1);
  write.resolve(undefined);
  await waitFor(() => expect(lists).toBe(2));

  await clock.user.click(screen.getByRole("button", { name: /second/ }));
  await waitFor(() => expect(header().getByText("second")).toBeInTheDocument());
  await act(async () => {
    refresh.resolve(undefined);
    await list.mock.results[1]?.value;
  });
  expect(header().getByText("second")).toBeInTheDocument();
});

describe("renaming the open template", () => {
  function opened(answer: () => unknown) {
    return serving([summary({ name: "flat-lay-01" })], null).on(
      "POST",
      "/api/templates/{name}/rename",
      answer,
    );
  }

  async function typeName(name: string) {
    const title = await screen.findByTitle("Double-click to rename");
    fireEvent.doubleClick(title);
    const input = screen.getByLabelText("Template name");
    fireEvent.change(input, { target: { value: name } });
    fireEvent.keyDown(input, { key: "Enter" });
  }

  it("selects the new name and says what followed", async () => {
    const server = opened(() => ({
      name: "tee",
      updated: ["listings/a/listing.yaml"],
      unresolved: [],
    }));
    render(<CalibratorPage />);
    await typeName("tee");
    server.templates = [summary({ name: "tee" })];

    expect(await screen.findByText("Renamed · 1 file updated")).toBeInTheDocument();
    const rename = server.taken.find((request) => request.path.endsWith("/rename"));
    expect(rename).toMatchObject({
      path: "/api/templates/flat-lay-01/rename",
      body: { new_name: "tee" },
    });
    expect(screen.getByTitle("Double-click to rename")).toHaveTextContent("tee");
  });

  it("selects the new name without waiting for the list to reload", async () => {
    const server = opened(() => ({ name: "tee", updated: [], unresolved: [] }));
    render(<CalibratorPage />);
    await screen.findByTitle("Double-click to rename");
    server.on("GET", "/api/templates", () => new Promise(() => {}));
    await typeName("tee");

    expect(await screen.findByText("Renamed")).toBeInTheDocument();
    expect(screen.getByTitle("Double-click to rename")).toHaveTextContent("tee");
  });

  it("names the files it could not update", async () => {
    const server = opened(() => ({
      name: "tee",
      updated: [],
      unresolved: ["listings/a/listing.yaml"],
    }));
    render(<CalibratorPage />);
    await typeName("tee");
    server.templates = [summary({ name: "tee" })];

    expect(
      await screen.findByText("Renamed. Check these by hand: listings/a/listing.yaml"),
    ).toBeInTheDocument();
  });

  it("keeps the field open beside the server's refusal", async () => {
    opened(() =>
      Response.json({ detail: "a template already exists named 'tee'" }, { status: 409 }),
    );
    render(<CalibratorPage />);
    await typeName("tee");

    expect(await screen.findByRole("alert")).toHaveTextContent("already exists");
    expect(screen.getByLabelText("Template name")).toHaveValue("tee");
  });
});
