// jsdom can't measure layout, so this pins the rules that keep the tray inside Etsy's reply
// column and the chip a small control in its toolbar row (real-page check: the column is
// about 560 px on a laptop and narrower in a small window).
import { describe, expect, it } from "vitest";
import app from "../../../ui/src/index.css?raw";
import css from "./panel.css?raw";

const rule = (selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|\\n)\\s*${escaped} \\{([^}]*)\\}`).exec(css)?.[2] ?? "";
};

describe("the reply-box assist's layout", () => {
  it("never grows past the reply column and answers to its width", () => {
    expect(rule(":host")).toMatch(/max-width: 100%/);
    expect(rule(".sa-root")).toMatch(/container-type: inline-size/);
    expect(rule(".sa-grid")).toMatch(/minmax\(0, 1fr\)/);
  });

  it("keeps the chip inline and short, so it can't push Etsy's Send out of its row", () => {
    expect(rule(":host(#studio-assist-chip)")).toMatch(/display: inline-flex/);
    expect(rule(".sa-chip")).toMatch(/white-space: nowrap/);
    expect(rule(".sa-chip__label")).toMatch(/max-width: 22ch/);
  });

  it("stacks the tray in a column narrower than 520 px", () => {
    const narrow = /@container \(max-width: 520px\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
    expect(narrow).toMatch(/\.sa-grid, \.sa-grid--reply \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  });

  it("floats only at the top of the page, away from the reply box", () => {
    expect(rule(".sa-floating")).toMatch(/position: fixed; top: 80px/);
  });
});

/** The custom properties a stylesheet sets; the last of a name wins, as in the cascade. */
const tokens = (source: string) =>
  new Map([...source.matchAll(/^ {2}(--[\w-]+): (.+);$/gm)].map((line) => [line[1], line[2]]));

describe("the assist's look", () => {
  it("has the app's own value for every token it copies", () => {
    const apps = tokens(app);
    const own = [...tokens(css)].filter(([name]) => name !== "--font-heading");
    expect(own.length).toBeGreaterThan(30);
    expect(own).toEqual(own.map(([name]) => [name, apps.get(name)]));
  });

  it("sets its titles in the app's heading face and its buttons in the body one", () => {
    const face = (source: string) => tokens(source).get("--font-heading")?.split(",")[0];
    expect(face(css)).toBe(face(app));
    expect(rule(".sa-tray__title")).toMatch(/font: 700 .* var\(--font-heading\)/);
    expect(rule(".sa-head__title")).toMatch(/font: 700 .* var\(--font-heading\)/);
    expect(rule("button")).toMatch(/font: 700 .* var\(--font-body\)/);
    expect(rule(".btn-primary")).toMatch(/color: #fff/);
  });
});
