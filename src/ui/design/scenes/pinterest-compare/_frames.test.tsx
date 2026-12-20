// Every Pinterest pin frame renders, and every data-goto in them lands on a frame that exists,
// so play mode has no dead links.
import { cleanup, render } from "@testing-library/react";
import type { ComponentType } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@marver-design/marver/content", () => ({
  Chart: () => <div data-testid="chart" />,
  Diagram: () => <div />,
  Doc: ({ children }: { children: unknown }) => <div>{children as never}</div>,
  Md: ({ children }: { children: string }) => <div>{children}</div>,
}));

const modules = import.meta.glob<{ default: ComponentType }>("../pinterest-*/[!_]*.tsx", { eager: true });
const frames = Object.entries(modules)
  .filter(([path]) => !path.endsWith(".test.tsx"))
  .map(([path, mod]) => [path.replace(/^\.\.\//, "").replace(/\.tsx$/, ""), mod.default] as const);
const ids = new Set(frames.map(([id]) => id));

afterEach(cleanup);

describe("Pinterest pin frames", () => {
  it("finds the three directions and the shared screens", () => {
    for (const id of ["pinterest-a-week/review", "pinterest-b-deck/review", "pinterest-c-grid/review", "pinterest-shared/settings", "pinterest-shared/results"])
      expect(ids).toContain(id);
  });

  it.each(frames)("%s renders and links only to real frames", (_, Frame) => {
    const { container } = render(<Frame />);
    const gotos = [...document.body.querySelectorAll("[data-goto]")].map((el) => el.getAttribute("data-goto")!);
    expect(container.innerHTML.length).toBeGreaterThan(0);
    for (const goto of gotos) expect(ids.has(goto), `${goto} is not a frame`).toBe(true);
  });
});
