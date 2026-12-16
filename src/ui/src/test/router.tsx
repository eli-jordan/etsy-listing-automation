import { render } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";

/** `routes` (a path pattern to the element it shows) under a router opened at `path`, with
 * `beside` (a probe or a navigating button) outside the routes. A data router like the app's,
 * since an editor holds its route while edits are unsaved. */
export function renderAt(path: string, routes: Record<string, ReactElement>, beside?: ReactNode) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <>
            {beside}
            <Outlet />
          </>
        ),
        children: Object.entries(routes).map(([pattern, element]) => ({ path: pattern, element })),
      },
    ],
    { initialEntries: [path] },
  );
  return { ...render(<RouterProvider router={router} />), router };
}
