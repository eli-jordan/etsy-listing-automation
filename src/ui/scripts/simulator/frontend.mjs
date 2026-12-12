import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "vite";

async function checkSimulator(target) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const res = await fetch(target + "/api/app-config", {
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);
    if (res) {
      if (res.ok && (await res.json()).simulator === true) return;
      throw new Error("Expected a simulator API.");
    }
    await sleep(150);
  }
  throw new Error("The simulator API did not start.");
}

export async function frontend(port, apiPort, pages, plugins = []) {
  if (port === 8000 || apiPort === 8000 || !Number.isInteger(apiPort))
    throw new Error("Invalid simulator port.");
  const target = "http://127.0.0.1:" + apiPort;
  await checkSimulator(target);
  const proxy = { target, changeOrigin: false };
  const server = await createServer({
    logLevel: "error",
    plugins: [
      {
        name: "simulator-pages",
        configureServer(vite) {
          vite.middlewares.use((req, _res, next) => {
            const path = req.url.split("?")[0].replace(/\/$/, "");
            if (
              pages.some(
                (page) =>
                  page === path ||
                  (page.endsWith("{rest:path}") && path.startsWith(page.split("{")[0])),
              )
            )
              req.url = "/simulator.html";
            next();
          });
        },
        transformIndexHtml() {
          return [
            {
              tag: "meta",
              attrs: { name: "simulator-annotations", content: "1" },
              injectTo: "head",
            },
          ];
        },
      },
      ...plugins,
    ],
    server: {
      host: "127.0.0.1",
      port,
      strictPort: true,
      cors: false,
      proxy: { "/api": proxy, "/simulator/uploads/": proxy },
    },
  });
  try {
    return await server.listen();
  } catch (error) {
    await server.close();
    throw error;
  }
}
