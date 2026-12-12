// React's development stack is only visible in the page's JavaScript world.
function sourceAt(x, y) {
  let element = document
    .elementsFromPoint(x, y)
    .find((el) => el.localName !== "simulator-annotations");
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
  const key = "edit:" + sender.tab.id;
  if (message.op === "dismiss") {
    await chrome.storage.session.remove(key);
    return {};
  }
  let response = await request(url.origin, message);
  if (message.op === "probe" && response.simulator) {
    const saved = (await chrome.storage.session.get(key))[key];
    return {
      simulator: true,
      pending: saved?.origin === url.origin ? saved.id : null,
    };
  }
  if (message.op !== "send") return response;
  if (response.authorize) {
    const auth = await loginToT3(url.origin, response.authorize);
    if (!auth.connected) return auth;
    response = await request(url.origin, message);
  }
  if (response.status) {
    await chrome.storage.session.set({
      [key]: { origin: url.origin, id: message.id },
    });
  }
  return response;
}

async function loginToT3(origin, authorize) {
  const login = new URL(authorize);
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
  return request(origin, {
    op: "authorize",
    code: result.searchParams.get("code"),
    state: result.searchParams.get("state"),
  });
}

chrome.tabs.onRemoved.addListener((tab) =>
  chrome.storage.session.remove("edit:" + tab),
);

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  handle(message, sender).then(reply, () =>
    reply({
      error: "Connection interrupted. Check T3 and the simulator, then retry.",
    }),
  );
  return true;
});
