import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { frontend } from "./frontend.mjs";

test("the public origin keeps buyer routes, seller routes and simulator data together", async (t) => {
  const backend = createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ simulator: true, host: req.headers.host, url: req.url }));
  }).listen(0, "127.0.0.1");
  t.after(() => backend.close());
  await once(backend, "listening");
  const server = await frontend(
    0,
    backend.address().port,
    ["/messages", "/messages/{rest:path}", "/your/orders/sold", "/simulator/purchase"],
    [
      {
        name: "html-only-test",
        config: () => ({
          server: { preTransformRequests: false },
          optimizeDeps: { noDiscovery: true },
        }),
      },
    ],
  );
  t.after(() => server.close());
  const host = "127.0.0.1:" + server.httpServer.address().port;
  const get = (path) => fetch("http://" + host + path, { headers: { accept: "text/html" } });
  for (const path of [
    "/messages",
    "/messages/42",
    "/your/orders/sold?order_id=5",
    "/simulator/purchase",
  ]) {
    const html = await (await get(path)).text();
    assert.match(html, /studio-assist-simulator/);
    assert.match(html, /@vite\/client/);
  }
  const app = await (await get("/orders")).text();
  assert.match(app, /src\/main.tsx/);
  assert.doesNotMatch(app, /studio-assist-simulator/);
  for (const path of ["/api/app-config", "/simulator/uploads/a.jpg"]) {
    assert.deepEqual(await (await get(path)).json(), { simulator: true, host, url: path });
  }
});

test("never targets the live app", async () => {
  await assert.rejects(frontend(8100, 8000), /simulator/i);
});
