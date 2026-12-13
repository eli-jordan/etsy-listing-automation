// SPIKE, throwaway. Writes cache/stress-project.json: the saved project with its images replaced by
// four stress scenes (text, shapes, pictures, every component), for the Node backend comparison.
//   node scripts/stress-project.mjs
import { readFile, writeFile } from "node:fs/promises";
import { ATTRS } from "../src/core/model.js";

const project = JSON.parse(await readFile("cache/project.json", "utf8"));
let n = 0;
const el = (type, props) => {
  const defaults = Object.fromEntries(ATTRS[type].map((a) => [a.key, a.default]));
  return { ...defaults, id: `s${n++}`, type, ...props };
};
const text = (props) => el("text", { fontFamily: "Montserrat", fontWeight: 700, fontSize: 90, fill: "#1f1d1a", ...props });
const LONG = "Wrapped text that runs over several lines so that line breaking, kerning and line height all have to agree";

const scenes = {
  "foo/cc1717-folded-with-hat-and-leaf-bay": [
    text({ text: "CURVED UP TOP", x: 1024, y: 420, width: 900, arc: 200, fontFamily: "Bebas Neue", fontWeight: 400, fontSize: 140, letterSpacing: 6 }),
    text({ text: "curved below", x: 1024, y: 700, width: 700, arc: -110, fontFamily: "Pacifico", fontWeight: 400, fontSize: 110, fill: "#b23a2d" }),
    text({ text: LONG, x: 520, y: 1100, width: 800, fontSize: 60, align: "left", lineHeight: 1.3 }),
    text({ text: LONG, x: 1500, y: 1100, width: 700, fontFamily: "Playfair Display", fontSize: 58, align: "right" }),
    text({ text: "Outlined & spaced", x: 1024, y: 1550, width: 1600, fontFamily: "Anton", fontWeight: 400, fontSize: 180, outline: 0.6, outlineColour: "#ffffff", letterSpacing: 12, fill: "#3a2312" }),
    text({ text: "Tilted, faded, shadowed", x: 1024, y: 1850, width: 1400, fontFamily: "Lobster", fontWeight: 400, fontSize: 120, rotation: -8, opacity: 0.7, shadow: 0.8 }),
    text({ text: "Café · naïve · 100%", x: 1024, y: 220, width: 1400, fontFamily: "Permanent Marker", fontWeight: 400, fontSize: 100, scaleX: 1.3 }),
  ],
  "foo/cc1717-hanging-on-fence-mustard": [
    el("shape", { shape: "rect", x: 450, y: 450, width: 600, height: 400, fill: "#7a4fd6", stroke: "#ffffff", strokeWidth: 18, cornerRadius: 60, shadow: 1 }),
    el("shape", { shape: "ellipse", x: 1500, y: 450, width: 700, height: 420, fill: "#f2b84b", rotation: 20, shadow: 0.5 }),
    el("shape", { shape: "line", x: 1024, y: 900, width: 1600, height: 0, stroke: "#1f1d1a", strokeWidth: 24 }),
    el("shape", { shape: "triangle", x: 500, y: 1400, width: 600, height: 520, fill: "#2d8a5f", stroke: "#1f1d1a", strokeWidth: 10, rotation: -12 }),
    el("shape", { shape: "star", x: 1500, y: 1400, width: 640, height: 640, fill: "#e0533d", stroke: "#ffffff", strokeWidth: 14, shadow: 0.9, opacity: 0.85 }),
    el("shape", { shape: "rect", x: 1024, y: 1850, width: 1400, height: 200, fill: "#ffffff", cornerRadius: 100, scaleX: 0.9, scaleY: 1.2 }),
  ],
  "artistic-boho-raccoon/cc1717-hanging-on-fence-black": [
    ...["paw_prints", "bone", "balloon", "butterfly", "artist_palette", "paw_prints", "bone", "butterfly"].map((s, i) =>
      el("image", { src: `stickers/fluent/${s}.svg`, fit: "contain", x: 260 + (i % 4) * 500, y: 300 + Math.floor(i / 4) * 450, width: 300, height: 300, rotation: i * 17 - 40, shadow: i % 2 ? 0.8 : 0 }),
    ),
    el("image", { src: "fixture/artistic-boho-raccoon/design.png", fit: "cover", focusX: 0.3, focusY: 0.6, x: 600, y: 1500, width: 700, height: 500, cornerRadius: 80, shadow: 0.7, rotation: 5 }),
    el("image", { src: "fixture/artistic-boho-raccoon/design.png", fit: "contain", x: 1500, y: 1500, width: 700, height: 500, opacity: 0.8 }),
    el("art", { src: "fixture/artistic-boho-raccoon/design.png", x: 1024, y: 1100, width: 400, height: 400, shadow: 1, rotation: -10 }),
  ],
  "artistic-calligraphy-capybara/cc1717-hanging-under-umbrella-white": project.presets.map((p, i) => ({
    id: `inst${i}`,
    type: "instance",
    preset: p.id,
    x: 400 + (i % 3) * 620,
    y: 400 + Math.floor(i / 3) * 620,
    rotation: (i % 2 ? 1 : -1) * 6,
    scale: Math.min(1, 560 / Math.max(p.width, p.height)),
    values: {},
  })),
};

project.images = Object.fromEntries(Object.entries(scenes).map(([k, elements]) => [k, { elements }]));
await writeFile("cache/stress-project.json", JSON.stringify(project));
console.log(Object.keys(scenes).join("\n"));
