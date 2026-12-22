// WCAG AA for normal text, worked out from the tokens in index.css: a new value for one of them
// can't make text too pale to read.
import { describe, expect, it } from "vitest";
import css from "./index.css?raw";

type Rgb = [number, number, number];

const RULES = css
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .split("}")
  .map((rule) => rule.split("{"))
  .filter((parts) => parts.length === 2)
  .map(([selectors = "", body = ""]) => ({
    selectors: selectors.split(",").map((selector) => selector.trim()),
    declarations: body.split(";").map((line) => {
      const colon = line.indexOf(":");
      return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
    }),
  }));

/** What the last rule with exactly this selector gives the property, as the cascade does. */
function declared(selector: string, property: string): string {
  const value = RULES.filter((rule) => rule.selectors.includes(selector))
    .flatMap((rule) => rule.declarations)
    .filter(([name]) => name === property)
    .at(-1)?.[1];
  if (value === undefined) throw new Error(`${selector} sets no ${property} in index.css`);
  return value;
}

function hex(colour: string): Rgb {
  const digits = colour.slice(1);
  const long = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
  if (!/^[0-9a-f]{6}$/i.test(long)) throw new Error(`not a colour: ${colour}`);
  return [0, 2, 4].map((at) => parseInt(long.slice(at, at + 2), 16)) as Rgb;
}

/** The colour a CSS value paints, over what is under it when part of it is transparent. */
function paint(value: string, under: Rgb): Rgb {
  const token = /^var\((--[\w-]+)\)$/.exec(value);
  if (token?.[1]) return paint(declared(":root", token[1]), under);
  const mix = /^color-mix\(in srgb, (.+?) ([\d.]+)%, (.+)\)$/.exec(value);
  if (!mix) return hex(value);
  const top = paint(mix[1] ?? "", under);
  const rest = mix[3] === "transparent" ? under : paint(mix[3] ?? "", under);
  const share = Number(mix[2]) / 100;
  return top.map((channel, i) => channel * share + (rest[i] ?? 0) * (1 - share)) as Rgb;
}

function luminance(colour: Rgb): number {
  const [r, g, b] = colour.map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(text: string, ground: string): number {
  const page = paint("var(--color-bg)", [255, 255, 255]);
  const under = paint(ground, page);
  const [light, dark] = [luminance(paint(text, under)), luminance(under)].sort((a, b) => b - a);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const AA = 4.5;
const PAGE = "var(--color-bg)";
const SURFACE = "var(--color-surface)";
const CARD = "var(--color-neutral-100)";

describe("text contrast", () => {
  it("is measured as WCAG does", () => {
    expect(contrast("#fff", "#000")).toBeCloseTo(21, 5);
    expect(contrast("#767676", "#fff")).toBeCloseTo(4.54, 2);
  });

  it.each(["--color-text", "--ink-muted", "--ink-soft", "--ink-faint"])(
    "reads in %s on the page, a surface and a card",
    (ink) => {
      for (const ground of [PAGE, SURFACE, CARD])
        expect(contrast(`var(${ink})`, ground), ground).toBeGreaterThanOrEqual(AA);
    },
  );

  it.each([
    ["the accent on the page", "var(--color-accent)", PAGE],
    ["the accent on a card", "var(--color-accent)", CARD],
    ["the darker accent on a surface", "var(--color-accent-700)", SURFACE],
  ])("reads in %s", (_name, text, ground) => {
    expect(contrast(text, ground)).toBeGreaterThanOrEqual(AA);
  });

  it.each([".btn-primary", ".btn-danger"])("reads on %s, pointed at and pressed too", (button) => {
    const text = declared(button, "color");
    for (const state of ["", ":hover:not(:disabled)", ":active:not(:disabled)"])
      expect(contrast(text, declared(button + state, "background")), state).toBeGreaterThanOrEqual(
        AA,
      );
  });

  it("reads in a ghost button, which can sit on a surface", () => {
    expect(contrast(declared(".btn-ghost", "color"), SURFACE)).toBeGreaterThanOrEqual(AA);
  });

  it.each([".tag-accent", ".tag-accent-2", ".tag-neutral", ".tag-warn", ".tag-dirty"])(
    "reads in a %s",
    (tag) => {
      expect(contrast(declared(tag, "color"), declared(tag, "background"))).toBeGreaterThanOrEqual(
        AA,
      );
    },
  );
});
