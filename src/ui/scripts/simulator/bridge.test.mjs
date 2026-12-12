import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { handle } from "./bridge.mjs";
import { extensionId } from "./oauth.mjs";

test("only the annotation extension can submit, and only the fixed operations are available", async (t) => {
  let calls = 0;
  const server = createServer(
    handle(() => ({
      send: async () => {
        calls++;
        return { status: "running" };
      },
    })),
  ).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port + "/__annotations";
  const origin = "chrome-extension://" + extensionId;
  const request = (payload, source = origin) =>
    fetch(url, {
      method: "POST",
      headers: { origin: source, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
  const note = {
    op: "send",
    id: randomUUID(),
    comment: "fix",
    path: "/",
    selector: "button",
    viewport: "1200x800",
  };
  assert.equal((await request(note, "http://localhost:8100")).status, 403);
  assert.equal((await request({ ...note, op: "t3_thread_launch" })).status, 400);
  assert.equal((await request({ ...note, comment: " " })).status, 400);
  assert.equal((await request({ ...note, comment: "x".repeat(33000) })).status, 400);
  assert.equal((await request(note)).status, 200);
  assert.equal(calls, 1);
});
