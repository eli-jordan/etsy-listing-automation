import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { extensionId } from "./oauth.mjs";
import { Session } from "./session.mjs";

function localSession() {
  const home = process.env.T3CODE_HOME || join(homedir(), ".t3");
  const state = JSON.parse(readFileSync(join(home, "userdata", "server-runtime.json"), "utf8"));
  const endpoint = new URL("/mcp", state.origin);
  if (endpoint.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(endpoint.hostname))
    throw new Error("Expected a local T3 server.");
  endpoint.hostname = "localhost";
  return new Session({
    endpoint,
    home: join(homedir(), ".simulator-annotations"),
    checkout: realpathSync("../.."),
  });
}

function validNote(input) {
  const text = (s, n) => typeof s === "string" && s.trim() && s.length <= n;
  return (
    text(input.id, 36) &&
    /^[0-9a-f-]{36}$/.test(input.id) &&
    text(input.comment, 4000) &&
    text(input.selector, 1500) &&
    text(input.path, 1024) &&
    text(input.viewport, 60) &&
    (input.source == null || text(input.source, 1000))
  );
}

async function parse(req) {
  let size = 0;
  const data = [];
  for await (const part of req) {
    size += part.length;
    if (size > 32768) return null;
    data.push(part);
  }
  return JSON.parse(Buffer.concat(data).toString());
}

export function handle(getSession) {
  return async (req, res, next) => {
    if (req.url !== "/__annotations") return next();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    function reply(status, value) {
      res.writeHead(status).end(JSON.stringify(value));
    }
    if (
      req.method !== "POST" ||
      req.headers.origin !== "chrome-extension://" + extensionId ||
      !/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host) ||
      req.headers["content-type"] !== "application/json"
    ) {
      return reply(403, { error: "Only the simulator extension can send edits." });
    }
    const data = await parse(req).catch(() => null);
    try {
      if (data?.op === "probe") return reply(200, { simulator: true });
      if (data?.op === "authorize") return reply(200, await getSession().authorize(data));
      if (data?.op === "status") return reply(200, await getSession().status(data.id));
      if (data?.op === "send" && validNote(data)) return reply(200, await getSession().send(data));
      return reply(400, { error: "Invalid annotation." });
    } catch (error) {
      const known = /^(T3 declined |Add the simulator |Invalid T3 sign-in)/.test(error.message);
      return reply(502, {
        error: known
          ? error.message
          : "Could not reach T3 Code. Check that it is running locally, then retry.",
      });
    }
  };
}

export function annotations(create = localSession) {
  let session;
  return {
    name: "simulator-annotations",
    configureServer(server) {
      server.middlewares.use(handle(() => (session ??= create())));
      server.httpServer.once("close", () => session?.close());
    },
  };
}
