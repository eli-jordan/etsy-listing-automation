import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalibratorPage } from "./App";
import { AUTOSAVE_DEBOUNCE_MS } from "./hooks/writeLoop";
import { PREVIEW_DEBOUNCE_MS } from "./hooks/usePreview";
import { calibratorServer, RUNTIME, summary } from "./test/calibratorServer";
import { controlledClock } from "./test/clock";
import { deferred } from "./test/helpers";
import { READY, SINGLE } from "./test/marigold";
import type { TemplateConfigState } from "./types";

const PHOTOWARP = {
  type: "photo-warp" as const,
  config: {
    displace: { enabled: true, strength: 0.2 },
    shade: { enabled: true, opacity: 0.8, blend: "multiply" as const },
  },
};

let server: ReturnType<typeof calibratorServer>;

function opening(config: TemplateConfigState) {
  server.disk.set("tee", { config, revision: "sha256:revision" });
}

/** How many requests went to paths ending `suffix`. */
function sent(suffix: string) {
  return server.log().filter((line) => line.endsWith(suffix)).length;
}

const SAVED_MARIGOLD = expect.objectContaining({
  name: "tee",
  ifMatch: '"sha256:revision"',
  body: expect.objectContaining({ mask_edits: [] }),
});

beforeEach(() => {
  server = calibratorServer([
    summary({ name: "tee", kind: "single", colours: [], width: 400, height: 200 }),
  ]);
  opening({ ...SINGLE, renderer: PHOTOWARP });
  server.preparation = {
    ...READY,
    maps: { ...READY.maps, can_render: false, state: "needs_preparation" },
  };
});
afterEach(() => {
  vi.useRealTimers();
});
describe("App Marigold workflow", () => {
  it("restores inactive renderer settings and never prepares on selection", async () => {
    render(<CalibratorPage />);
    await screen.findByLabelText("Renderer");
    fireEvent.change(screen.getByLabelText("Renderer"), { target: { value: "marigold" } });
    expect(screen.getByText("Advanced settings", { exact: false })).toBeInTheDocument();
    expect(screen.getByLabelText("Fabric texture")).toHaveValue("25");
    fireEvent.change(screen.getByLabelText("Fabric texture"), { target: { value: "62" } });
    fireEvent.change(screen.getByLabelText("Renderer"), { target: { value: "photo-warp" } });
    expect(screen.getByLabelText("Wrinkle strength")).toHaveValue("20");
    fireEvent.change(screen.getByLabelText("Renderer"), { target: { value: "marigold" } });
    expect(screen.getByLabelText("Fabric texture")).toHaveValue("62");
    expect(server.jobs).toEqual([]);
  });
  it("loads last saved inactive settings after reopening, and explicitly saves before preparation", async () => {
    server.preparation = {
      ...server.preparation,
      renderer_settings: {
        marigold: {
          appearance: {
            lighting_source: "photo",
            lighting_strength: 0.7,
            fabric_texture: 0.4,
            print_shine: 0.2,
          },
          inference: { num_inference_steps: 12, ensemble_size: 5 },
        },
      },
    };
    render(<CalibratorPage />);
    await screen.findByLabelText("Renderer");
    await waitFor(() => expect(sent("/preparation")).toBeGreaterThan(0));
    fireEvent.change(screen.getByLabelText("Renderer"), { target: { value: "marigold" } });
    expect(screen.getByLabelText("Fabric texture")).toHaveValue("40");
    const button = await screen.findByRole("button", { name: "Prepare template" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(server.jobs).toHaveLength(1));
    expect(server.log().indexOf("PUT /api/templates/tee/config")).toBeLessThan(
      server.log().indexOf("POST /api/preparation/jobs"),
    );
    expect(server.jobs[0]?.config_revision).toBe(READY.config_revision);
    expect(server.puts).toEqual([SAVED_MARIGOLD]);
    expect(server.puts[0]?.body.config).toMatchObject({ renderer: { type: "marigold" } });
  });
  it("refuses to enqueue when the revision save failed", async () => {
    server.onPut = () => Response.json({ detail: "stale" }, { status: 412 });
    render(<CalibratorPage />);
    fireEvent.change(await screen.findByLabelText("Renderer"), { target: { value: "marigold" } });
    const button = screen.getByRole("button", { name: "Prepare template" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    const alerts = await screen.findAllByRole("alert");
    expect(server.jobs).toEqual([]);
    expect(alerts.map((alert) => alert.textContent)).toContainEqual(
      expect.stringContaining("stale"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Reload template" }));
    await waitFor(() => expect(sent("/tee/config")).toBe(3)); // read, refused PUT, read
  });
  it("does not invalidate unchanged advanced settings", async () => {
    opening(SINGLE);
    render(<CalibratorPage />);
    fireEvent.click(await screen.findByText("Advanced settings", { exact: false }));
    fireEvent.click(screen.getByText("Save settings"));
    await act(async () => {});
    expect(server.puts).toEqual([]);
  });
});

it("authorizes changed-photo mask recovery explicitly and preserves calibration edits", async () => {
  opening(SINGLE);
  server.preparation = {
    ...READY,
    maps: {
      ...READY.maps,
      state: "out_of_date",
      can_render: false,
      reason: "photo_changed",
      message: "The main photo changed.",
    },
    placements: [
      { placement_id: null, mask_available: false, mask_reason: "photo mismatch", undo_count: 0 },
    ],
  };
  render(<CalibratorPage />);
  await screen.findByLabelText("Renderer");
  fireEvent.change(screen.getByLabelText("Fabric texture"), { target: { value: "51" } });
  const button = screen.getByRole("button", { name: "Reset masks and prepare" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() =>
    expect(server.jobs).toEqual([
      expect.objectContaining({ action: "prepare_again", reset_masks_for_photo: true }),
    ]),
  );
  expect(server.puts).toEqual([SAVED_MARIGOLD]);
  expect(server.puts[0]?.body.config).toMatchObject({
    renderer: { config: { appearance: { fabric_texture: 0.51 } } },
  });
});

it("shows loading while a saved template config is pending instead of kind assignment", async () => {
  const held = deferred<undefined>();
  server.on("GET", "/api/templates/{name}/config", async () => {
    await held.promise;
    return Response.json(
      { ...SINGLE, renderer: PHOTOWARP },
      { headers: { ETag: '"sha256:revision"', "Last-Modified": "Wed, 17 Sep 2026 18:30:00 GMT" } },
    );
  });
  render(<CalibratorPage />);
  await screen.findByText("Loading template...");
  expect(screen.queryByText(/Choose a template kind/)).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Renderer")).not.toBeInTheDocument();
  held.resolve(undefined);
  expect(await screen.findByLabelText("Renderer")).toHaveValue("photo-warp");
});

it("never treats retained Photo warp readiness as prepared Marigold maps", async () => {
  server.preparation = {
    ...READY,
    maps: { state: "not_required", can_render: true },
    placements: [
      { placement_id: null, mask_available: false, mask_reason: "Prepare first", undo_count: 0 },
    ],
  };
  render(<CalibratorPage />);
  await screen.findByLabelText("Renderer");
  await waitFor(() => expect(sent("/preparation")).toBeGreaterThan(0));
  fireEvent.change(screen.getByLabelText("Renderer"), { target: { value: "marigold" } });
  await waitFor(() =>
    expect(document.querySelector(".mg-preparation .mg-status")).toHaveTextContent(
      "Needs preparation",
    ),
  );
  expect(screen.queryByRole("button", { name: "Prepare again" })).not.toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Prepare template" })).toBeInTheDocument();
  expect(server.jobs).toEqual([]);
});

it("shows Preparing while an explicit prepare request is pending", async () => {
  opening(SINGLE);
  server.preparation = READY;
  const runtime = deferred<undefined>();
  server
    .on("POST", "/api/preparation/jobs", () => new Promise(() => {}))
    .on("GET", "/api/marigold/runtime", async () => {
      await runtime.promise;
      return RUNTIME;
    });
  render(<CalibratorPage />);
  const button = await screen.findByRole("button", { name: "Prepare again" });
  expect(button).toBeDisabled();
  expect(server.log()).not.toContain("POST /api/preparation/jobs");
  runtime.resolve(undefined);
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(server.log()).toContain("POST /api/preparation/jobs"));
  expect(document.querySelector(".mg-preparation .mg-status")).toHaveTextContent("Preparing");
  expect(button).toBeDisabled();
});

it("waits for the current composite before autosaving and refreshing readiness", async () => {
  opening(SINGLE);
  server.preparation = READY;
  const clock = controlledClock();
  const edited = deferred<undefined>();
  server.on("POST", "/api/templates/{name}/preview", async () => {
    if (sent("/preview") > 1) await edited.promise;
    return new Response(new Blob(["png"]));
  });
  render(<CalibratorPage />);
  const texture = await screen.findByLabelText("Fabric texture");
  await waitFor(() => expect(sent("/preview")).toBe(1));
  fireEvent.change(texture, { target: { value: "62" } });
  await clock.advance(PREVIEW_DEBOUNCE_MS);
  expect(sent("/preview")).toBe(2);
  // The whole autosave debounce, measured from the edit: a save would be due
  // now were the composite not still out.
  await clock.advance(AUTOSAVE_DEBOUNCE_MS);
  expect(server.puts).toEqual([]);
  const reads = sent("/preparation");
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(sent("/preparation")).toBe(reads);
  edited.resolve(undefined);
  await waitFor(() => expect(sent("/preparation")).toBeGreaterThan(reads));
  // Already past its debounce, so the save is due the moment the gate opens.
  await clock.advance(0);
  expect(server.puts).toHaveLength(1);
});

it("resumes fresh readiness when a pending Marigold preview is unmounted by renderer selection", async () => {
  opening(SINGLE);
  server.preparation = READY;
  const stale = deferred<undefined>();
  server.on("POST", "/api/templates/{name}/preview", async () => {
    if (sent("/preview") === 1) await stale.promise;
    return new Response(new Blob(["png"]));
  });
  // The Photo warp frame lands first, then the stale Marigold one.
  vi.mocked(URL.createObjectURL)
    .mockClear()
    .mockReturnValueOnce("blob:photo-warp")
    .mockReturnValueOnce("blob:stale-marigold");
  render(<CalibratorPage />);
  await screen.findByLabelText("Fabric texture");
  await waitFor(() => expect(sent("/preview")).toBe(1));
  const reads = sent("/preparation");
  fireEvent.change(screen.getByLabelText("Renderer"), { target: { value: "photo-warp" } });
  await screen.findByLabelText("Wrinkle strength");
  await act(async () => window.dispatchEvent(new Event("focus")));
  await waitFor(() => expect(sent("/preparation")).toBeGreaterThan(reads));
  await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledTimes(1));
  stale.resolve(undefined);
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:stale-marigold"));
  expect(screen.getByLabelText("Renderer")).toHaveValue("photo-warp");
});
