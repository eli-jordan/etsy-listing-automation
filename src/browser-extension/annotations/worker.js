// React's development stack is only visible in the page's JavaScript world.
function sourceAt(x, y) {
  let element = document.elementFromPoint(x, y);
  while (
    element?.shadowRoot?.elementFromPoint(x, y) &&
    element.shadowRoot.elementFromPoint(x, y) !== element
  ) {
    element = element.shadowRoot.elementFromPoint(x, y);
  }
  const key = Object.keys(element ?? {}).find((key) =>
    key.startsWith("__reactFiber$"),
  );
  const frames = [];
  for (
    let fiber = element?.[key];
    fiber && frames.length < 4;
    fiber = fiber.return
  ) {
    const match = fiber._debugStack?.stack?.match(
      /\/src\/[\w./-]+\.[jt]sx?(?:\?[^:\s)]*)?(?::\d+:\d+)?/,
    );
    const frame = match?.[0].replace(/\?[^:]*/, "");
    if (frame && !frames.includes(frame)) frames.push(frame);
  }
  return frames.join(" ← ").slice(0, 1000) || null;
}

async function request(origin, body) {
  const response = await fetch(origin + "/__annotations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(25000),
  });
  return response.json();
}

async function handle(message, sender) {
  const url = new URL(sender.url);
  if (
    sender.frameId !== 0 ||
    !sender.tab ||
    url.protocol !== "http:" ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.port === "8000"
  )
    return {};
  if (message.op === "source") {
    const [frame] = await chrome.scripting.executeScript({
      target: { tabId: sender.tab.id },
      world: "MAIN",
      func: sourceAt,
      args: [message.x, message.y],
    });
    return { source: frame.result };
  }
  const response = await request(url.origin, message);
  if (!response.authorize || message.op !== "send") return response;
  const login = new URL(response.authorize);
  if (
    login.protocol !== "http:" ||
    login.hostname !== "localhost" ||
    login.pathname !== "/oauth/mcp/authorize"
  )
    throw new Error();
  const redirect = await chrome.identity.launchWebAuthFlow({
    url: login.href,
    interactive: true,
  });
  const result = new URL(redirect);
  if (result.origin + result.pathname !== chrome.identity.getRedirectURL("t3"))
    throw new Error();
  const auth = await request(url.origin, {
    op: "authorize",
    code: result.searchParams.get("code"),
    state: result.searchParams.get("state"),
  });
  if (!auth.connected) return auth;
  return request(url.origin, message);
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  handle(message, sender).then(reply, () =>
    reply({
      error: "Connection interrupted. Check T3 and the simulator, then retry.",
    }),
  );
  return true;
});
