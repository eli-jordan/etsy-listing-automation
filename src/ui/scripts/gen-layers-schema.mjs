import { mkdir, readFile, writeFile } from "node:fs/promises";
import { layerSchema } from "../src/layers/core/schema.ts";

const target = new URL("../../etsy_listings/core/layers/layers-schema.json", import.meta.url);
const generated = JSON.stringify(layerSchema(), null, 2) + "\n";
if (process.argv.includes("--check")) {
  if ((await readFile(target, "utf8")) !== generated) {
    console.error("layers-schema.json is stale: run `npm run build` in src/ui.");
    process.exit(1);
  }
} else {
  await mkdir(new URL(".", target), { recursive: true });
  await writeFile(target, generated);
}
