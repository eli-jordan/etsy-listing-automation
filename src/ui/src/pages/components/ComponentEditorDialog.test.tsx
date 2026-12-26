import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import type { Component } from "../../layers/core/types";
import { fakeApi, refusal } from "../../test/api";
import { renderAt } from "../../test/router";
import { rememberPreviewImage } from "./usePreviewImage";
import { ComponentEditorDialog } from "./ComponentEditorDialog";

vi.mock("../../layers/editor/Canvas", () => ({ Canvas: () => null }));

const BADGE: Component = {
  id: "badge",
  name: "Badge",
  size: [800, 600],
  variables: [{ name: "caption", label: "Caption", kind: "text", default: "Hello" }],
  elements: [],
};

beforeEach(() => localStorage.clear());

const ImageProbe = () => (
  <>
    <p>Image opened</p>
    <p>Image opened with {useLocation().search}</p>
  </>
);

function openEditor(at = "/graphic-components/badge") {
  const disk = { component: BADGE, version: 1, refuse: null as Response | null };
  const api = fakeApi()
    .on("GET", "/api/graphic-components", () => [])
    .on("GET", "/api/graphic-components/{component_id}", () => ({
      component: disk.component,
      version: `${disk.version}`,
    }))
    .on("PUT", "/api/graphic-components/{component_id}", ({ body }) => {
      if (disk.refuse) return disk.refuse.clone();
      const sent = body as { component: Component; version: string };
      if (sent.version !== `${disk.version}`) return refusal(412, "stale");
      disk.component = sent.component;
      disk.version += 1;
      return { component: disk.component, version: `${disk.version}` };
    })
    .on("GET", "/api/graphic-components/{component_id}/usages", () => [])
    .on("GET", "/api/listings", () => [{ name: "cat" }, { name: "dog" }, { name: "take-a-hike" }])
    .on("GET", "/api/listings/{name}", ({ params }) => ({
      name: params.name,
      media: [
        { id: "one", template: "flat-lay", colour: "ivory" },
        { id: "two", template: "fence", colour: "moss" },
      ],
    }))
    .on("GET", "/api/listings/{name}/layers/{entry}/context", () => ({ context: {} }));
  renderAt(at, {
    "/graphic-components": <p>Library</p>,
    "/graphic-components/:id": <ComponentEditorDialog id="badge" />,
    "/listings/:name/images/:entry": <ImageProbe />,
  });
  return { disk, api };
}
const editor = async () => within(await screen.findByRole("dialog", { name: "Component editor" }));
const rename = (dialog: Awaited<ReturnType<typeof editor>>, name: string) =>
  fireEvent.change(dialog.getByLabelText("Component name"), { target: { value: name } });

it("previews on the image it was opened from, and on another without changing the component", async () => {
  const { api, disk } = openEditor("/graphic-components/badge?from=dog%2Ftwo");
  const dialog = await editor();
  const preview = await dialog.findByRole("button", { name: /Preview on: dog · fence/ });
  fireEvent.click(preview);
  fireEvent.click(dialog.getByRole("button", { name: "cat" }));
  fireEvent.click(await dialog.findByRole("button", { name: /^flat-lay/ }));

  expect(await dialog.findByRole("button", { name: /Preview on: cat · flat-lay/ })).toBeVisible();
  await waitFor(() =>
    expect(api.taken.map(({ path }) => path)).toContain("/api/listings/cat/layers/one/context"),
  );
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  expect(await screen.findByText("Image opened")).toBeVisible();
  expect(api.taken.filter(({ method }) => method === "PUT")).toEqual([]);
  expect(disk.component).toBe(BADGE);
});

it("goes back to that image with what its address said of where its editor was opened from", async () => {
  const kept = "review=b1%2Fr1&image=one";
  openEditor(`/graphic-components/badge?from=dog%2Ftwo&selected=copy&${kept}`);
  fireEvent.click((await editor()).getByRole("button", { name: "Close" }));
  expect(await screen.findByText(`Image opened with ?${kept}&selected=copy`)).toBeVisible();
});

it("previews on the image last worked on, when it was opened from none", async () => {
  rememberPreviewImage("dog", "two");
  openEditor();
  const dialog = await editor();
  expect(await dialog.findByRole("button", { name: /Preview on: dog · fence/ })).toBeVisible();
});

it("finds a listing to preview on by any words of its name, and remembers it", async () => {
  const user = userEvent.setup();
  openEditor();
  const dialog = await editor();
  await user.click(await dialog.findByRole("button", { name: /Preview on: cat/ }));
  const listings = within(dialog.getByRole("group", { name: "Listings" }));
  await user.type(dialog.getByRole("searchbox", { name: "Search listings" }), "Hike take");
  expect(listings.getAllByRole("button").map((row) => row.textContent)).toEqual(["take-a-hike"]);
  await user.keyboard("{Enter}");

  expect(await dialog.findByRole("button", { name: /Preview on: take-a-hike/ })).toBeVisible();
  expect(localStorage.getItem("component-editor-preview")).toBe("take-a-hike/");
});

it("saves on close and goes back to the library", async () => {
  const { disk } = openEditor();
  const dialog = await editor();
  rename(dialog, "Round badge");
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));

  expect(await screen.findByText("Library")).toBeVisible();
  expect(disk.component.name).toBe("Round badge");
});

it("stays open on a component changed elsewhere, and keeps mine when asked", async () => {
  const { disk } = openEditor();
  const dialog = await editor();
  disk.component = { ...BADGE, name: "Theirs" };
  disk.version = 2;
  rename(dialog, "Mine");
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));

  fireEvent.click(await dialog.findByRole("button", { name: "Keep mine" }));

  await waitFor(() => expect(disk.component.name).toBe("Mine"));
  expect(screen.queryByText("Library")).toBeNull();
});

it("holds the first close on every failed save, even after one that worked", async () => {
  const { disk } = openEditor();
  const dialog = await editor();
  const close = () => fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  disk.refuse = refusal(500, "The disk is full");
  rename(dialog, "First");
  close();
  expect(await dialog.findByRole("alert")).toHaveTextContent("The disk is full");
  disk.refuse = null;
  fireEvent.click(dialog.getByRole("button", { name: "Retry save" }));
  await dialog.findByText("Saved");

  disk.refuse = refusal(500, "Still full");
  rename(dialog, "Second");
  close();
  expect(await dialog.findByRole("alert")).toHaveTextContent("Still full");
  expect(screen.queryByText("Library")).toBeNull();

  close();
  expect(await screen.findByText("Library")).toBeVisible();
  expect(disk.component.name).toBe("First");
});

it("says when a component is gone, with a way back", async () => {
  fakeApi().on("GET", "/api/graphic-components/{component_id}", () =>
    refusal(404, "No component badge"),
  );
  renderAt("/graphic-components/badge", {
    "/graphic-components": <p>Library</p>,
    "/graphic-components/:id": <ComponentEditorDialog id="badge" />,
  });
  expect(await screen.findByText(/No component badge/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(await screen.findByText("Library")).toBeVisible();
});
