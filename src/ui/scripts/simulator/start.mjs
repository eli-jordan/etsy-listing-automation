import { readFileSync } from "node:fs";
import { frontend } from "./frontend.mjs";

const [port, apiPort] = process.argv.slice(2).map(Number);
await frontend(port, apiPort, JSON.parse(readFileSync(0, "utf8")));
