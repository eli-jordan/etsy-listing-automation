import { describe, expect, it } from "vitest";
import mainSource from "../main.tsx?raw";
import tailwindSource from "../tailwind.css?raw";
import { PHONE_LANDSCAPE_QUERY, PHONE_QUERY } from "./usePhone";

// CSS has no constants a media query can name, so each stylesheet spells the
// phone query out. This holds every spelling to usePhone.ts: a rule written
// for "(max-width: 700px)" alone would leave a sideways phone on half the
// phone layout.
const stylesheets = import.meta.glob<string>("../**/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});

const MOTION = " and (prefers-reduced-motion: no-preference)";

/** A portrait phone alone: the editor head pairs its two buttons on a line of their own there. */
const PHONE_PORTRAIT_QUERY = "(max-width: 700px) and (orientation: portrait)";

function mediaQueries(css: string): string[] {
  return [...css.matchAll(/@media([^{]+)\{/g)].map((match) =>
    (match[1] ?? "").replace(/\s+/g, " ").trim(),
  );
}

function aboutThePhone(query: string): boolean {
  return query.includes("700px") || query.includes("orientation: landscape");
}

/** The query with a reduced-motion condition taken off each clause. */
function withoutMotion(query: string): string {
  return query
    .split(",")
    .map((clause) => clause.trim().replace(MOTION, ""))
    .join(", ");
}

describe("the phone query in the stylesheets", () => {
  it("is the one usePhone.ts defines, its sideways clause, or a portrait phone", () => {
    const misspelt = Object.entries(stylesheets).flatMap(([file, css]) =>
      mediaQueries(css)
        .filter(aboutThePhone)
        .filter(
          (query) =>
            ![PHONE_QUERY, PHONE_LANDSCAPE_QUERY, PHONE_PORTRAIT_QUERY].includes(
              withoutMotion(query),
            ),
        )
        .map((query) => `${file}: @media ${query}`),
    );
    expect(misspelt).toEqual([]);
  });

  it("finds the stylesheets it checks", () => {
    expect(Object.keys(stylesheets)).toEqual(
      expect.arrayContaining([
        "./shell.css",
        "../index.css",
        "../tailwind.css",
        "../pages/admin/admin.css",
      ]),
    );
  });
});

describe("main.tsx's last imports", () => {
  it("are the phone stylesheet, after every desktop rule, then Tailwind's utilities", () => {
    const imports = [...mainSource.matchAll(/(?:^import|\bfrom)\s+["']([^"']+)["']/gm)].map(
      (match) => match[1],
    );
    expect(imports.slice(-2)).toEqual(["./phone/index.css", "./tailwind.css"]);
  });
});

describe("the Tailwind variants", () => {
  it("are phone: for the phone query and phone-landscape: for its sideways clause", () => {
    const variants = Object.fromEntries(
      [...tailwindSource.matchAll(/@custom-variant\s+([\w-]+)\s*\{\s*@media([^{]+)\{/g)].map(
        (match) => [match[1], (match[2] ?? "").replace(/\s+/g, " ").trim()],
      ),
    );
    expect(variants).toEqual({ phone: PHONE_QUERY, "phone-landscape": PHONE_LANDSCAPE_QUERY });
  });
});
