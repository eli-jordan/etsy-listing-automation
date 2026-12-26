import { fileURLToPath } from "node:url";

interface Modules {
  getModuleInfo(id: string): { importedIds: string[] } | null;
}

/** What a page loads outright: its first module, what that imports, and what those do. */
function loadedBy(first: string, modules: Modules): Set<string> {
  const found = new Set<string>();
  const add = (id: string) => {
    if (found.has(id)) return;
    found.add(id);
    modules.getModuleInfo(id)?.importedIds.forEach(add);
  };
  // Vite names modules with forward slashes on Windows too.
  add(fileURLToPath(new URL(first, import.meta.url)).replaceAll("\\", "/"));
  return found;
}

/** Names the file a module goes in: one for what every page loads, and one for what the buyer
 * simulator's pages load of it too. Left alone, the build makes a file for each set of pages that
 * share a module, so each page with code of its own splits the app further, and every file costs
 * every page a request and the names it passes on. */
export function everyPageFiles() {
  let app: Set<string> | undefined;
  let simulator: Set<string> | undefined;
  return (id: string, modules: Modules): string | null => {
    app ??= loadedBy("src/main.tsx", modules);
    simulator ??= loadedBy("src/simulator/main.tsx", modules);
    if (!app.has(id)) return null;
    return simulator.has(id) ? "shared" : "main";
  };
}
