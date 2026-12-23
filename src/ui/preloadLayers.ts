import type { Plugin } from "vite";
import { PHONE_QUERY } from "./src/phone/usePhone.ts";

/** What edits an image's layers on its page on a phone (`pages/editor/lazyEditors.ts`). */
const LAYERS = "/src/pages/editor/phone/layerEditing.ts";

/** Runs once the page has asked for the app's own files, so they come first. */
const preload = (files: string[]) => `
if (/^\\/listings\\/[^/]+\\/images\\/./.test(location.pathname) && matchMedia(${JSON.stringify(PHONE_QUERY)}).matches)
  for (const href of ${JSON.stringify(files)})
    document.head.append(Object.assign(document.createElement("link"), { rel: "modulepreload", crossOrigin: "", href }));
`;

/** Loads the layers' code beside the app's own when a phone opens at an image. Were the
 * app to ask for it, it would take the browser's few connections just as the page starts its
 * reads. */
export function preloadLayers(): Plugin {
  return {
    name: "preload-layers",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, { bundle = {}, filename }) {
        if (!filename.endsWith("/index.html")) return [];
        const files = new Set<string>();
        const add = (name: string) => {
          const file = bundle[name];
          if (file?.type !== "chunk" || files.has(name) || html.includes(name)) return;
          files.add(name);
          file.imports.forEach(add);
        };
        for (const [name, file] of Object.entries(bundle))
          if (file.type === "chunk" && file.facadeModuleId?.endsWith(LAYERS)) add(name);
        if (files.size === 0) throw new Error(`no file of the build starts at ${LAYERS}`);
        const children = preload([...files].map((name) => `/${name}`));
        return [{ tag: "script", children, injectTo: "head" }];
      },
    },
  };
}
