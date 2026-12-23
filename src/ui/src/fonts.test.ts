import { describe, expect, it } from "vitest";
import fontsSource from "./fonts.css?raw";
import indexSource from "./index.css?raw";
import mainSource from "./main.tsx?raw";

const stylesheets = import.meta.glob<string>("./**/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("the app's faces", () => {
  it("come from no font host, so a cold open never waits on one", () => {
    const remote = Object.entries(stylesheets)
      .filter(([, css]) => /@import\s+url\(\s*["']?https?:|fonts\.googleapis\.com/.test(css))
      .map(([file]) => file);
    expect(remote).toEqual([]);
  });

  it("are bundled for every family index.css names", () => {
    for (const family of ["figtree", "inter", "zilla-slab"]) {
      expect(fontsSource).toContain(`@fontsource/${family}/`);
    }
  });

  it("stand in for the heading face at its own size until it arrives", () => {
    expect(indexSource).toContain('--font-heading: "Zilla Slab", "Zilla Slab Fallback"');
    const standIns = fontsSource
      .split("@font-face")
      .filter((rule) => rule.includes('font-family: "Zilla Slab Fallback"'));
    expect(standIns).not.toEqual([]);
    for (const rule of standIns) {
      expect(rule).toContain("size-adjust:");
      expect(rule).toContain("ascent-override:");
      expect(rule).toContain("descent-override:");
    }
  });

  it("load before the app's own stylesheet", () => {
    const imports = [...mainSource.matchAll(/^import\s+["']([^"']+\.css)["']/gm)].map(
      (match) => match[1],
    );
    expect(imports.slice(0, 2)).toEqual(["./fonts.css", "./index.css"]);
  });
});
