import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function fakeT3(t, root = process.cwd()) {
  const calls = [];
  let url;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    function json(value, code = 200) {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    }
    if (req.url.startsWith("/.well-known/oauth-protected-resource"))
      return json({ resource: url + "/mcp", authorization_servers: [url] });
    if (req.url.startsWith("/.well-known/oauth-authorization-server"))
      return json({
        issuer: url,
        authorization_endpoint: url + "/oauth/mcp/authorize",
        registration_endpoint: url + "/register",
        token_endpoint: url + "/token",
        grant_types_supported: ["authorization_code"],
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
      });
    if (req.url.startsWith("/oauth/mcp/authorize?")) {
      const query = new URL(req.url, url).searchParams;
      const callback = new URL(query.get("redirect_uri"));
      callback.searchParams.set("code", "approved");
      callback.searchParams.set("state", query.get("state"));
      return res.writeHead(302, { Location: callback.href }).end();
    }
    if (req.url === "/register") return json({ client_id: "test", ...JSON.parse(raw) }, 201);
    if (req.url === "/token") {
      assert.equal(new URLSearchParams(raw).get("code"), "approved");
      return json({ token_type: "Bearer", access_token: "token" });
    }
    if (req.headers.authorization !== "Bearer token") {
      res.setHeader(
        "WWW-Authenticate",
        'Bearer resource_metadata="' + url + '/.well-known/oauth-protected-resource/mcp"',
      );
      return json({}, 401);
    }
    if (req.method !== "POST") return json({}, 405);
    const { id, method, params } = JSON.parse(raw);
    const reply = (result) => json({ jsonrpc: "2.0", id, result });
    if (method === "initialize") {
      calls.push("initialize");
      res.setHeader("mcp-session-id", "persistent");
      return reply({
        protocolVersion: params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "fake", version: "1" },
      });
    }
    assert.equal(req.headers["mcp-session-id"], "persistent");
    if (method.startsWith("notifications/")) return res.writeHead(202).end();
    const { name, arguments: args } = params;
    calls.push({ name, args });
    const responses = {
      t3_project_list: {
        projects: [{ id: "project", workspaceRoot: root }],
        nextCursor: null,
      },
      t3_thread_launch: {
        threadId: "thread",
        runId: "first",
        status: "running",
        link: "[test](t3-thread://v2/local/thread)",
      },
      t3_thread_send: { threadId: "thread", runId: "next", status: "queued" },
      t3_thread_wait: {
        threadId: "thread",
        runId: args.runId,
        status: "completed",
        timedOut: false,
      },
    };
    reply({ content: [], structuredContent: responses[name] });
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  url = "http://localhost:" + server.address().port;
  const home = await mkdtemp(join(tmpdir(), "annotation-test-"));
  t.after(() => rm(home, { recursive: true, force: true }));
  return { calls, url, home };
}
