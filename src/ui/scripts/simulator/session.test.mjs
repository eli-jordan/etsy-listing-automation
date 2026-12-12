import test from "node:test";
import assert from "node:assert/strict";
import { fakeT3 } from "./fake-t3.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { Session } from "./session.mjs";

test("OAuth, one session, one project lookup and one coding thread across sends", async (t) => {
  const { calls, url, home } = await fakeT3(t);
  const session = new Session({ endpoint: new URL(url + "/mcp"), home, checkout: process.cwd() });
  t.after(() => session.close());
  const note = {
    id: randomUUID(),
    comment: "Make this wider",
    selector: "button.action",
    path: "/orders",
    threadId: "wrong",
  };
  const { authorize } = await session.send(note);
  const state = new URL(authorize).searchParams.get("state");
  assert.ok(state);
  await assert.rejects(session.authorize({ state: "invalid", code: "approved" }));
  await session.authorize({ state, code: "approved" });
  const [first, retry] = await Promise.all([session.send(note), session.send(note)]);
  assert.deepEqual(first, retry);
  assert.equal(first.status, "running");
  assert.equal((await session.status(note.id)).status, "completed");
  await session.send({ ...note, id: randomUUID() });
  assert.deepEqual(
    calls.map((c) => c.name ?? c),
    ["initialize", "t3_project_list", "t3_thread_launch", "t3_thread_wait", "t3_thread_send"],
  );
  assert.equal(calls[2].args.projectId, "project");
  assert.equal(calls[2].args.workspaceStrategy.type, "root");
  assert.match(calls[2].args.message, /Make this wider/);
  assert.equal(calls[4].args.threadId, "thread");
  assert.equal(calls[4].args.mode, "queue");
  await session.status(note.id);
  assert.equal(calls.at(-1).args.runId, "first");
});

test("a linked checkout stays in the simulator worktree and a saved grant survives restart", async (t) => {
  const { calls, url, home } = await fakeT3(t);
  const checkout = join(home, "current");
  const metadata = join(home, "meta");
  await mkdir(checkout);
  await mkdir(metadata);
  await writeFile(join(checkout, ".git"), "gitdir: " + metadata);
  await writeFile(join(metadata, "commondir"), join(process.cwd(), ".git"));
  const settings = { endpoint: new URL(url + "/mcp"), home, checkout };
  const first = new Session(settings);
  const note = { id: randomUUID(), comment: "update" };
  const { authorize } = await first.send(note);
  await first.authorize({ state: new URL(authorize).searchParams.get("state"), code: "approved" });
  await first.close();
  const next = new Session(settings);
  t.after(() => next.close());
  await next.send(note);
  assert.deepEqual(calls.at(-1).args.workspaceStrategy, {
    type: "existing_worktree",
    worktreePath: checkout,
  });
});
