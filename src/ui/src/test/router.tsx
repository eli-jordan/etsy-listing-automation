import { render } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/** `routes` (a path pattern to the element it shows) under a router opened at `path`, with
 * `beside` (a probe or a navigating button) outside the routes. */
export function renderAt(path: string, routes: Record<string, ReactElement>, beside?: ReactNode) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      {beside}
      <Routes>
        {Object.entries(routes).map(([pattern, element]) => (
          <Route key={pattern} path={pattern} element={element} />
        ))}
      </Routes>
    </MemoryRouter>,
  );
}
