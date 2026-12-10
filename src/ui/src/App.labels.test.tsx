import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalibratorPage } from "./App";
import { AUTOSAVE_DEBOUNCE_MS } from "./hooks/writeLoop";
import { PREVIEW_DEBOUNCE_MS } from "./hooks/usePreview";
import { calibratorServer, summary } from "./test/calibratorServer";
import { controlledClock } from "./test/clock";
import { deferred, must } from "./test/helpers";
import { READY, SINGLE } from "./test/marigold";
import type { TemplateConfigState, TemplateSummary } from "./types";

const READ = "sha256:read";

function tee(over: Partial<TemplateSummary> = {}): TemplateSummary {
  return summary({ name: "tee", kind: "single", colours: [], width: 400, height: 200, ...over });
}

let server: ReturnType<typeof calibratorServer>;

function opening(config: TemplateConfigState) {
  server.disk.set("tee", { config, revision: READ });
}

function bar() {
  return within(screen.getByRole("group", { name: "Labels" }));
}

function header() {
  return within(screen.getByRole("banner"));
}

/** Types a label with no suggestion to take its place, and presses Enter. */
async function addLabel(text: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Add label" }));
  const field = screen.getByRole("textbox", { name: "Add a label" });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: "Enter" });
}

/** How many requests went to paths ending `suffix`. */
function sent(suffix: string) {
  return server.log().filter((line) => line.endsWith(suffix)).length;
}

/** Previews answer once `frame` settles. */
function holdingPreviews() {
  const frame = deferred<undefined>();
  server.on("POST", "/api/templates/{name}/preview", async () => {
    await frame.promise;
    return new Response(new Blob(["png"]));
  });
  return frame;
}

beforeEach(() => {
  server = calibratorServer([tee()]);
  opening(SINGLE);
  server.preparation = { ...READY, config_revision: READ };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the Labels bar", () => {
  it("stays hidden until the template has a kind", async () => {
    server.templates = [tee({ kind: null, has_config: false, status: "needs-calibration" })];
    server.disk.clear();

    render(<CalibratorPage />);

    await screen.findByText("What kind of template is this?");
    expect(screen.queryByRole("group", { name: "Labels" })).not.toBeInTheDocument();
  });

  it("says why a template cannot be read, rather than offering a kind", async () => {
    server.on("GET", "/api/templates/{name}/config", () =>
      Response.json({ detail: "needs repair: the last save did not finish" }, { status: 409 }),
    );

    render(<CalibratorPage />);

    // The load failure and the header's save line are both alerts.
    const alerts = await screen.findAllByRole("alert");
    expect(alerts.map((alert) => alert.textContent)).toContainEqual(
      expect.stringContaining("needs repair: the last save did not finish"),
    );
    expect(screen.queryByText("What kind of template is this?")).not.toBeInTheDocument();
  });

  it("stays on show on both Calibrate and Preview", async () => {
    opening({ ...SINGLE, labels: ["cosy"] });
    render(<CalibratorPage />);
    await screen.findByRole("group", { name: "Labels" });

    fireEvent.click(screen.getByRole("tab", { name: "Preview" }));

    expect(bar().getByText("cosy")).toBeInTheDocument();
  });

  it("suggests labels from the catalog", async () => {
    server.templates = [tee(), tee({ name: "other", labels: ["theme:christmas"] })];
    render(<CalibratorPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Add label" }));

    expect(screen.getByRole("option", { name: "theme:christmas" })).toBeInTheDocument();
  });

  it("shows a chip only once the save lands, and refreshes the rail", async () => {
    const clock = controlledClock();
    render(<CalibratorPage />);
    await addLabel("cosy");
    server.templates = [tee({ labels: ["cosy"] })];

    expect(bar().queryByText("cosy")).not.toBeInTheDocument();
    expect(header().getByRole("status")).toHaveTextContent("Saving…");

    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    await waitFor(() => expect(bar().getByText("cosy")).toBeInTheDocument());
    expect(server.puts).toEqual([
      {
        name: "tee",
        ifMatch: `"${READ}"`,
        body: expect.objectContaining({ config: { ...SINGLE, labels: ["cosy"] }, mask_edits: [] }),
      },
    ]);
    await waitFor(() =>
      expect(within(screen.getByRole("navigation")).getByText("cosy")).toBeInTheDocument(),
    );
  });

  it("removes a chip only once the save lands", async () => {
    opening({ ...SINGLE, labels: ["cosy"] });
    const clock = controlledClock();
    render(<CalibratorPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Remove cosy" }));
    expect(bar().getByText("cosy")).toBeInTheDocument();

    await clock.advance(AUTOSAVE_DEBOUNCE_MS);
    await waitFor(() => expect(bar().queryByText("cosy")).not.toBeInTheDocument());
  });

  it("leaves chips as they were on a failed save, with the error beside the bar", async () => {
    server.onPut = () => Response.json({ detail: "boom" }, { status: 500 });
    const clock = controlledClock();
    render(<CalibratorPage />);
    await addLabel("cosy");

    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    await waitFor(() => expect(bar().getByRole("alert")).toHaveTextContent("boom"));
    expect(bar().queryByText("cosy")).not.toBeInTheDocument();

    server.onPut = null;
    await addLabel("warm");
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    await waitFor(() => expect(bar().getByText("cosy")).toBeInTheDocument());
    expect(bar().getByText("warm")).toBeInTheDocument();
    expect(bar().queryByRole("alert")).not.toBeInTheDocument();
  });

  it("offers today's Reload template for a conflict, which discards the draft", async () => {
    server.onPut = () => Response.json({ detail: "stale" }, { status: 412 });
    const clock = controlledClock();
    render(<CalibratorPage />);
    await addLabel("cosy");

    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    await waitFor(() => expect(bar().getByRole("alert")).toHaveTextContent("stale"));
    fireEvent.click(screen.getByRole("button", { name: "Reload template" }));
    await waitFor(() => expect(sent("/tee/config")).toBe(3)); // read, refused PUT, read
    await screen.findByRole("group", { name: "Labels" });
    expect(bar().queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says nothing beside the bar when a save of something else fails", async () => {
    server.onPut = () => Response.json({ detail: "boom" }, { status: 500 });
    const clock = controlledClock();
    render(<CalibratorPage />);
    const texture = await screen.findByLabelText("Fabric texture");
    await clock.advance(PREVIEW_DEBOUNCE_MS);

    fireEvent.change(texture, { target: { value: "62" } });
    await clock.advance(PREVIEW_DEBOUNCE_MS);
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);

    await waitFor(() => expect(header().getByRole("alert")).toHaveTextContent("boom"));
    expect(bar().queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("a label save and the calibrator's preview", () => {
  it("sends the labels of the revision a preview names", async () => {
    opening({ ...SINGLE, labels: ["cosy"] });
    render(<CalibratorPage />);

    await waitFor(() => expect(server.previews("editor")).toHaveLength(1));

    expect(server.previews("editor")[0]).toMatchObject({
      calibration_revision: READ,
      labels: ["cosy"],
    });
  });

  it("neither re-fetches nor blocks either view", async () => {
    const clock = controlledClock();
    render(<CalibratorPage />);
    await screen.findByRole("group", { name: "Labels" });
    await clock.advance(PREVIEW_DEBOUNCE_MS);
    fireEvent.click(screen.getByRole("tab", { name: "Preview" }));
    await waitFor(() => expect(server.previews("full")).toHaveLength(1));
    expect(server.previews("editor")).toHaveLength(1);
    const reads = sent("/preparation");

    await addLabel("cosy");
    await clock.advance(PREVIEW_DEBOUNCE_MS);
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);
    await waitFor(() => expect(bar().getByText("cosy")).toBeInTheDocument());
    await clock.advance(PREVIEW_DEBOUNCE_MS);

    expect(screen.queryByText(/Waiting for current calibration status/)).not.toBeInTheDocument();
    expect(sent("/preparation")).toBe(reads);

    // Any later read reports the revision the label save moved the file to.
    server.preparation = { ...READY, config_revision: must(server.disk.get("tee")).revision };
    await act(async () => window.dispatchEvent(new Event("focus")));
    await waitFor(() => expect(sent("/preparation")).toBe(reads + 1));
    await clock.advance(PREVIEW_DEBOUNCE_MS);

    expect(screen.queryByText(/Waiting for current calibration status/)).not.toBeInTheDocument();
    expect(server.previews("editor")).toHaveLength(1);
    expect(server.previews("full")).toHaveLength(1);
  });

  it("keeps the frame already on the way when the save lands first", async () => {
    const frame = holdingPreviews();
    vi.mocked(URL.createObjectURL).mockReturnValueOnce("blob:frame");
    const clock = controlledClock();
    render(<CalibratorPage />);
    await screen.findByRole("group", { name: "Labels" });
    await clock.advance(PREVIEW_DEBOUNCE_MS);
    expect(server.previews("editor")).toHaveLength(1);

    await addLabel("cosy");
    await clock.advance(AUTOSAVE_DEBOUNCE_MS);
    expect(server.puts).toEqual([]);

    frame.resolve(undefined);
    await waitFor(() => expect(URL.createObjectURL).toHaveReturnedWith("blob:frame"));
    await clock.advance(0);
    await waitFor(() => expect(bar().getByText("cosy")).toBeInTheDocument());
    await clock.advance(PREVIEW_DEBOUNCE_MS);

    expect(server.previews("editor")).toHaveLength(1);
    expect(screen.getByAltText("Rendered preview")).toHaveAttribute("src", "blob:frame");
  });

  it("keeps the status on show while a pending preview holds the save", async () => {
    const frame = holdingPreviews();
    const clock = controlledClock();
    render(<CalibratorPage />);
    await screen.findByRole("group", { name: "Labels" });
    await clock.advance(PREVIEW_DEBOUNCE_MS);

    await addLabel("cosy");
    await clock.advance(AUTOSAVE_DEBOUNCE_MS * 3);

    expect(server.puts).toEqual([]);
    expect(header().getByRole("status")).toHaveTextContent("Saving…");
    expect(bar().queryByText("cosy")).not.toBeInTheDocument();

    frame.resolve(undefined);
    await waitFor(() => expect(server.puts).toHaveLength(1));
    await clock.advance(0);
    await waitFor(() => expect(bar().getByText("cosy")).toBeInTheDocument());
    expect(header().getByRole("status")).toHaveTextContent(/^Saved/);
  });
});
