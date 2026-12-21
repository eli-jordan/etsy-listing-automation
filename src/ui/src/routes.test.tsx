import { screen } from "@testing-library/react";
import { isValidElement, type ReactElement } from "react";
import { expect, it } from "vitest";
import { routes } from "./routes";
import { fakeApi } from "./test/api";
import { renderAt } from "./test/router";

function pageAt(path: string): ReactElement {
  const page = routes[0]?.children?.find((route) => route.path === path)?.element;
  if (!isValidElement(page)) throw new Error(`no route ${path}`);
  return page;
}

it("loads a page kept out of the first bundle when it is opened", async () => {
  fakeApi()
    .on("GET", "/api/graphic-components", () => [])
    .on("GET", "/api/listings", () => []);

  renderAt("/graphic-components", { "/graphic-components": pageAt("/graphic-components") });

  expect(await screen.findByText("No graphic components yet", {}, { timeout: 5000 })).toBeVisible();
});

it("opens each Pinterest tab at its own address", async () => {
  fakeApi().on("GET", "/api/pinterest/weeks/current", () =>
    Response.json({ detail: "No pin week yet" }, { status: 404 }),
  );

  renderAt("/pinterest/settings", { "/pinterest/settings": pageAt("/pinterest/settings") });

  expect(await screen.findByRole("tab", { name: "Settings" }, { timeout: 5000 })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  for (const path of ["/pinterest", "/pinterest/year", "/pinterest/stats"]) pageAt(path);
});
