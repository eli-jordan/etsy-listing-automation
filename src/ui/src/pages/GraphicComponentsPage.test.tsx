import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Component, Layer } from "../layers/core/types";
import { type FakeApi, fakeApi, refusal } from "../test/api";
import { renderAt } from "../test/router";
import { GraphicComponentsPage } from "./GraphicComponentsPage";

const named = (id: string, name: string): Component => ({
  id,
  name,
  size: [800, 600],
  variables: [],
  elements: [],
});
const row = (component: Component, variable_count: number, usage_count: number) => ({
  component,
  variable_count,
  usage_count,
});
const BADGE = named("badge", "Badge");

function openPage(rows: () => unknown[]): FakeApi {
  const api = fakeApi()
    .on("GET", "/api/graphic-components", rows)
    .on("GET", "/api/listings", () => []);
  renderAt("/graphic-components", {
    "/graphic-components": <GraphicComponentsPage />,
    "/graphic-components/:id": <p>Component opened</p>,
  });
  return api;
}

it("creates a component and opens its editor", async () => {
  openPage(() => []).on("POST", "/api/graphic-components", () => ({
    component: named("new-component-1", "New component 1"),
    version: "v1",
  }));
  expect(await screen.findByText("No graphic components yet")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "New component" }));

  expect(await screen.findByText("Component opened")).toBeVisible();
});

it("says what each component holds and where it is used", async () => {
  openPage(() => [
    row(BADGE, 3, 2),
    row(named("plain", "Plain"), 1, 1),
    row(named("x", "X"), 0, 0),
  ]);

  expect(await screen.findByText("3 components")).toBeVisible();
  const card = (name: string) => within(screen.getByRole("article", { name }));
  expect(card("Badge").getByText("3 variables · Used on 2 images")).toBeVisible();
  expect(card("Plain").getByText("1 variable · Used on 1 image")).toBeVisible();
  expect(card("X").getByText("0 variables · Not used yet")).toBeVisible();
  fireEvent.click(card("Badge").getByRole("link", { name: "Edit" }));
  expect(await screen.findByText("Component opened")).toBeVisible();
});

it("keeps a component whose delete is refused, and deletes it on a second try", async () => {
  let present = true;
  let refuse = true;
  const copy: Layer = { id: "copy", type: "component", component: "badge", x: 1, y: 1, values: {} };
  openPage(() => (present ? [row(BADGE, 0, 1)] : []))
    .on("GET", "/api/graphic-components/{component_id}", () => ({
      component: BADGE,
      version: "1",
    }))
    .on("GET", "/api/graphic-components/{component_id}/usages", () => [
      { listing: "dog", entry: "one" },
    ])
    .on("GET", "/api/listings/{name}/layers/{entry}", () => ({ layers: [copy], version: "1" }))
    .on("GET", "/api/listings/{name}/layers/{entry}/context", () => ({ context: {}, assets: {} }))
    .on("POST", "/api/graphic-components/{component_id}/delete", () => {
      if (refuse) return refusal(412, "dog/one changed since it was read");
      present = false;
      return new Response(null, { status: 204 });
    });

  fireEvent.click(await screen.findByRole("button", { name: "Delete Badge" }));
  const dialog = within(screen.getByRole("dialog", { name: "Delete Badge?" }));
  expect(dialog.getByText(/used on 1 image\. Those copies become plain elements/)).toBeVisible();
  fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
  expect(await dialog.findByText(/Nothing was deleted: dog\/one changed/)).toBeVisible();
  expect(screen.getByRole("article", { name: "Badge" })).toBeInTheDocument();

  refuse = false;
  fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(screen.queryByRole("article", { name: "Badge" })).toBeNull());
  expect(screen.queryByRole("dialog")).toBeNull();
});
