import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { fakeApi } from "../test/api";
import { renderAt } from "../test/router";
import { GraphicComponentsPage } from "./GraphicComponentsPage";

it("creates a backend component and opens its stable route", async () => {
  fakeApi()
    .on("GET", "/api/graphic-components", () => [])
    .on("POST", "/api/graphic-components", () => ({
      component: {
        id: "new-component-1",
        name: "New component 1",
        size: [800, 600],
        variables: [],
        elements: [],
      },
      version: "v1",
    }));
  renderAt("/graphic-components", {
    "/graphic-components": <GraphicComponentsPage />,
    "/graphic-components/:id": <p>Component opened</p>,
  });
  fireEvent.click(await screen.findByRole("button", { name: "New component" }));
  expect(await screen.findByText("Component opened")).toBeVisible();
});
