// SPIKE, throwaway. Google Fonts as local TTF files: the browser and Node load the SAME file, so a
// font can't render differently on the two sides because of a different file or format.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
export const CACHE = path.join(ROOT, "cache");
const FONTS = path.join(CACHE, "fonts");

const safe = (family) => family.replace(/[^A-Za-z0-9]+/g, "-");

/** The catalogue, trimmed to what the picker needs: [{ f, c, p, w }] by popularity. */
export async function catalogue() {
  const file = path.join(CACHE, "catalogue.json");
  if (existsSync(file)) return JSON.parse(await readFile(file, "utf8"));
  const res = await fetch("https://fonts.google.com/metadata/fonts");
  const raw = JSON.parse((await res.text()).replace(/^\)\]\}'\s*/, ""));
  const list = raw.familyMetadataList
    .filter((m) => !m.isNoto || m.family === "Noto Sans" || m.family === "Noto Serif")
    .map((m) => ({ f: m.family, c: m.category, p: m.popularity, w: Object.keys(m.fonts ?? {}).filter((k) => /^\d+$/.test(k)).map(Number) }))
    .sort((a, b) => a.p - b.p);
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, JSON.stringify(list));
  return list;
}

/** Path of the family's TTF at 400 or 700 (falling back to 400), downloading it once. */
export async function fontFile(family, weight = 400) {
  await mkdir(FONTS, { recursive: true });
  for (const w of weight === 700 ? [700, 400] : [400]) {
    const file = path.join(FONTS, `${safe(family)}-${w}.ttf`);
    if (existsSync(file)) return { file, weight: w };
    const css = await (
      await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${w}`, { headers: { "User-Agent": "Mozilla/4.0" } })
    ).text();
    const url = css.match(/url\((https:[^)]+\.ttf)\)/)?.[1];
    if (!url) continue;
    const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
    await writeFile(file, bytes);
    return { file, weight: w };
  }
  throw new Error(`no TTF for ${family} ${weight}`);
}
