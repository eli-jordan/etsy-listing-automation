import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./client";
import {
  createGraphicComponent,
  deleteGraphicComponent,
  getLayerContext,
  getLayers,
  graphicComponentUsages,
  listGraphicComponents,
  saveGraphicComponent,
  saveLayers,
} from "./layers";
import { fakeApi, refusal } from "../test/api";
import type { Component, Layer } from "../layers/core/types";

afterEach(() => {
  vi.restoreAllMocks();
});

const TEXT: Layer = { id: "el_1", type: "text", text: "Hi {listing.name}", x: 10, y: 20 };
const BADGE: Component = {
  id: "round-badge",
  name: "Round badge",
  size: [520, 520],
  variables: [{ name: "top", label: "Top line", kind: "text", default: "Made for" }],
  elements: [],
};

describe("layer files", () => {
  it("reads an image's layers with the version the next save names", async () => {
    const server = fakeApi().on("GET", "/api/listings/{name}/layers/{entry}", () => ({
      layers: [TEXT],
      version: "absent",
    }));

    await expect(getLayers("pet tee", "fl-black")).resolves.toEqual({
      layers: [TEXT],
      version: "absent",
    });
    expect(server.taken[0]?.path).toBe("/api/listings/pet%20tee/layers/fl-black");
  });

  it("saves the layers against a version and says when they changed meanwhile", async () => {
    const server = fakeApi().on("PUT", "/api/listings/{name}/layers/{entry}", () =>
      refusal(409, "fl-black.yaml changed since it was loaded; reload it first"),
    );

    await expect(saveLayers("pet", "fl-black", [TEXT], "v1")).rejects.toEqual(
      new ApiError(409, "fl-black.yaml changed since it was loaded; reload it first"),
    );
    expect(server.taken[0]?.body).toEqual({ layers: [TEXT], version: "v1" });
  });

  it("reads the image's layer context and its asset URLs", async () => {
    const found = {
      context: { listing: { name: "pet" } },
      assets: { "designs/x.png": "/api/files/designs/shop/x" },
    };
    const server = fakeApi().on("GET", "/api/listings/{name}/layers/{entry}/context", () => found);

    await expect(getLayerContext("pet", "fl-black")).resolves.toEqual(found);
    expect(server.taken[0]?.path).toBe("/api/listings/pet/layers/fl-black/context");
  });
});

describe("graphic components", () => {
  it("lists, creates, reads usages and saves components", async () => {
    const summary = { component: BADGE, version: "v1", variable_count: 1, usage_count: 2 };
    const server = fakeApi()
      .on("GET", "/api/graphic-components", () => [summary])
      .on("POST", "/api/graphic-components", () => ({ component: BADGE, version: "v1" }))
      .on("GET", "/api/graphic-components/{component_id}/usages", () => [
        { listing: "pet", entry: "e" },
      ])
      .on("PUT", "/api/graphic-components/{component_id}", () => ({
        component: BADGE,
        version: "v2",
      }));

    await expect(listGraphicComponents()).resolves.toEqual([summary]);
    await expect(createGraphicComponent()).resolves.toEqual({ component: BADGE, version: "v1" });
    await expect(graphicComponentUsages("round-badge")).resolves.toEqual([
      { listing: "pet", entry: "e" },
    ]);
    await expect(saveGraphicComponent(BADGE, "v1")).resolves.toEqual({
      component: BADGE,
      version: "v2",
    });
    expect(server.taken.at(-1)?.path).toBe("/api/graphic-components/round-badge");
    expect(server.taken.at(-1)?.body).toEqual({ component: BADGE, version: "v1" });
  });

  it("deletes a component with the layer files the client rewrote", async () => {
    const server = fakeApi().on(
      "POST",
      "/api/graphic-components/{component_id}/delete",
      () => new Response(null, { status: 204 }),
    );
    const files = [{ listing: "pet", entry: "e", layers: [TEXT], version: "v3" }];

    await deleteGraphicComponent("round-badge", files);

    expect(server.taken[0]?.path).toBe("/api/graphic-components/round-badge/delete");
    expect(server.taken[0]?.body).toEqual({ files });
  });
});
