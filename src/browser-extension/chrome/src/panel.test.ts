// jsdom can't measure layout, so this pins the rules that keep the docked panel inside
// Etsy's sidebar, which is about 220 px wide on an 800 px window (real-page check).
import { describe, expect, it } from "vitest";
import css from "./panel.css?raw";

const rule = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|\\n)\\s*${escaped} \\{([^}]*)\\}`).exec(css)?.[2] ?? "";
};

describe("the docked panel in a narrow sidebar", () => {
  it("never grows past its column and answers to the column's width", () => {
    expect(rule(".sa-panel--docked")).toMatch(/max-width: 100%/);
    expect(rule(".sa-panel--docked")).toMatch(/container-type: inline-size/);
    expect(rule(":host")).toMatch(/max-width: 100%/);
  });

  it("shrinks the images, and wraps the buttons and the header", () => {
    expect(rule(".sa-attach")).toMatch(/minmax\(0, 1fr\)/);
    expect(rule(".sa-actions")).toMatch(/flex-wrap: wrap/);
    expect(rule(".sa-head")).toMatch(/flex-wrap: wrap/);
  });

  it("stacks the images and the buttons in a column narrower than 260 px", () => {
    const narrow = /@container \(max-width: 260px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(narrow).toMatch(/\.sa-attach \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    expect(narrow).toMatch(/\.sa-actions button \{[^}]*flex-basis: 100%/);
  });
});
