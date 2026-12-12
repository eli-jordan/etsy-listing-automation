(async function () {
  if (
    !document.head.querySelector(
      'meta[name="simulator-annotations"][content="1"]',
    )
  )
    return;
  const rpc = (message) =>
    chrome.runtime
      .sendMessage(message)
      .catch(() => ({ error: "Reload this tab to reconnect." }));
  const probe = await rpc({ op: "probe" });
  if (!probe?.simulator) return;

  const host = document.createElement("simulator-annotations");
  host.popover = "manual";
  host.setAttribute("role", "region");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host {all:initial;position:fixed;inset:auto 18px 18px auto;overflow:visible;border:0;background:transparent;padding:0;margin:0;color:#183330;font:14px/1.45 system-ui,sans-serif;color-scheme:light}
      *{box-sizing:border-box}
      [hidden]{display:none!important}
      button,textarea{font:inherit}
      button,a{cursor:pointer}
      button{display:inline-flex;align-items:center;justify-content:center;gap:8px;background:#115b51;color:white;font-weight:600;border:none;border-radius:10px;padding:9px 14px}
      button:hover{background:#0b433c}
      button:focus-visible,textarea:focus-visible,a:focus-visible{outline:3px solid #59b6ac;outline-offset:2px}
      #toggle,section{box-shadow:0 5px 22px #13292330,0 1px 4px #13292320}
      #toggle{border-radius:24px;padding:11px 16px}
      section{width:min(336px, calc(100vw - 36px));background:#fffefa;border:1px solid #d6ded9;border-radius:16px;padding:15px}
      header,footer{display:flex;align-items:center;gap:8px;justify-content:space-between}
      header{font-weight:650;font-size:15px}
      .quiet{background:transparent;color:#36544f;padding:5px 7px}
      .quiet:hover{background:#e7f2ed}
      #target{font:12px/1.5 ui-monospace,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#38665c;padding:4px 0}
      textarea{display:block;resize:vertical;width:100%;padding:9px;margin:7px 0 12px;border-radius:8px;border:1px solid #bdcdc7;background:white;color:inherit;min-height:78px}
      #feedback{font-size:13px;overflow-wrap:anywhere;margin:6px 0 10px}
      #hint,a{font-size:12px;color:#466862}
      #outline{pointer-events:none;position:fixed;background:#23c9ad1c;border:2px solid #07836a;box-shadow:0 0 0 1px white;border-radius:4px}
      #surface{position:fixed;inset:0;cursor:crosshair}
      #surface:not([hidden]) ~ #toggle{pointer-events:none}
    </style>
    <div id="surface" hidden></div><div id="outline" hidden></div>
    <button id="toggle" title="Pick an element (Alt+Shift+A)">
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 2H2v6m10-6h6v6M2 12v6h6M8 8l10 4-4 1.5L12 18Z"/></svg>
      <span>Annotate</span>
    </button>
    <section hidden>
      <header><span id="heading"></span><button class="quiet" id="close" aria-label="Close">✕</button></header>
      <div id="target"></div>
      <textarea placeholder="What should change?" aria-label="Describe the change" maxlength="4000"></textarea>
      <div id="feedback" role="status"></div>
      <footer>
        <span id="hint">Ctrl + Enter to send</span>
        <a hidden>Open in T3 ↗</a>
        <button id="send">Send to T3</button>
      </footer>
    </section>`;
  document.body.append(host);
  host.showPopover();
  const find = (selector) => root.querySelector(selector);
  const surface = find("#surface");
  const toggle = find("#toggle"),
    panel = find("section"),
    outline = find("#outline"),
    input = find("textarea");
  const send = find("#send"),
    feedback = find("#feedback"),
    link = find("a");
  let mode = "idle",
    element,
    note,
    timer;

  function label(text) {
    host.setAttribute("aria-label", text);
  }
  function idle(text = "Annotate") {
    clearTimeout(timer);
    if (note) void rpc({ op: "dismiss" });
    mode = "idle";
    label(text);
    toggle.querySelector("span").textContent = text;
    toggle.hidden = false;
    panel.hidden = surface.hidden = outline.hidden = true;
    input.value = "";
    element = note = null;
  }

  function pick() {
    idle("Click an element · Esc");
    surface.hidden = false;
    mode = "pick";
  }

  function draw() {
    if (!element?.isConnected) {
      outline.hidden = true;
      return;
    }
    const { left, top, width, height } = element.getBoundingClientRect();
    Object.assign(outline.style, {
      left: left + "px",
      top: top + "px",
      width: width + "px",
      height: height + "px",
    });
    outline.hidden = false;
  }

  function selector(target) {
    const parts = [];
    for (let el = target; el && parts.length < 6; el = el.parentElement) {
      const classes = [...el.classList]
        .filter((c) => /^[a-zA-Z_-][\w-]{0,42}$/.test(c))
        .slice(0, 3);
      const index = el.parentElement
        ? [...el.parentElement.children].indexOf(el) + 1
        : 1;
      parts.unshift(
        [el.localName, ...classes].join(".") + ":nth-child(" + index + ")",
      );
    }
    return parts.join(" > ").slice(-1500);
  }

  function targetAt({ clientX: x, clientY: y }) {
    let el = document
      .elementsFromPoint(x, y)
      .find((candidate) => candidate !== host);
    while (el?.shadowRoot) {
      const child = el.shadowRoot.elementFromPoint(x, y);
      if (!child || child === el) break;
      el = child;
    }
    return el;
  }

  let lookup;
  function describe(event) {
    element = targetAt(event);
    if (!element) return;
    surface.hidden = true;
    const x = event.clientX,
      y = event.clientY;
    const selected = {
      id: crypto.randomUUID(),
      selector: selector(element),
      path: location.pathname.slice(0, 1024),
      viewport: innerWidth + "×" + innerHeight + " at " + x + "," + y,
      source: null,
    };
    note = selected;
    mode = "write";
    draw();
    lookup = rpc({ op: "source", x, y }).then((result) => {
      if (typeof result?.source === "string") selected.source = result.source;
    });
    toggle.hidden = true;
    panel.hidden = input.hidden = send.hidden = find("#hint").hidden = false;
    link.hidden = true;
    label("Describe the change");
    find("#heading").textContent = "Describe the change";
    find("#target").textContent = selected.selector.split(" > ").pop();
    feedback.textContent = "";
    send.textContent = "Send to T3";
    input.focus();
  }

  function showStatus(result) {
    if (result.error || result.authorize) {
      feedback.textContent = result.error || "Sign in to T3 to continue.";
      label(feedback.textContent);
      const tracking = mode === "status";
      mode = tracking ? "disconnected" : "write";
      input.hidden = tracking;
      send.hidden = false;
      send.textContent = tracking ? "Check again" : "Retry";
      if (!tracking) input.focus();
      return;
    }
    const url = result.link?.match(/\((t3-thread:\/\/[^)]+)\)$/)?.[1];
    if (url) {
      link.href = url;
      link.hidden = false;
    }
    if (result.status === "completed") {
      idle("Edit complete");
      timer = setTimeout(() => idle(), 3500);
      return;
    }
    input.hidden = find("#hint").hidden = outline.hidden = send.hidden = true;
    const waiting = ["preparing", "starting", "running", "queued"].includes(
      result.status,
    );
    mode = "status";
    const text = waiting
      ? "T3 · " + result.status
      : result.status === "waiting"
        ? "T3 needs your input"
        : "T3 · " + (result.status || "check thread");
    label(text);
    find("#heading").textContent = text;
    feedback.textContent = waiting
      ? "Edits appear here as files change."
      : "Check the thread in T3 Code.";
    if (waiting) {
      const current = note;
      timer = setTimeout(async () => {
        const answer = await rpc({ op: "status", id: current.id });
        if (mode === "status" && note === current) showStatus(answer);
      }, 1300);
    }
  }

  async function submit() {
    if (mode !== "write" || !input.value.trim()) return;
    mode = "sending";
    if (note.comment && note.comment !== input.value)
      note.id = crypto.randomUUID();
    note.comment = input.value;
    send.hidden = input.hidden = true;
    outline.hidden = find("#hint").hidden = true;
    feedback.textContent = "Connecting to T3…";
    const current = note;
    await Promise.race([
      lookup,
      new Promise((resolve) => setTimeout(resolve, 500)),
    ]);
    if (note !== current) return;
    const answer = await rpc({ op: "send", ...current });
    if (mode === "sending" && note === current) showStatus(answer);
  }

  toggle.onclick = (e) => {
    if (e.isTrusted) mode === "pick" ? idle() : pick();
  };
  find("#close").onclick = (e) => {
    if (e.isTrusted) idle();
  };
  send.onclick = (e) => {
    if (!e.isTrusted) return;
    if (mode === "disconnected") showStatus({ status: "running" });
    else void submit();
  };
  window.addEventListener(
    "keydown",
    (e) => {
      if (!e.isTrusted || e.isComposing) return;
      if (e.altKey && e.shiftKey && e.code === "KeyA")
        mode === "idle" ? pick() : idle();
      else if (e.key === "Escape" && mode !== "idle") idle();
      else if (
        e.key === "Enter" &&
        (e.ctrlKey || e.metaKey) &&
        mode === "write" &&
        root.activeElement === input
      )
        void submit();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
  surface.onpointermove = (e) => {
    element = targetAt(e);
    draw();
  };
  surface.onpointerdown = (e) => e.preventDefault();
  surface.onclick = (e) => {
    if (e.isTrusted) describe(e);
  };
  window.addEventListener(
    "scroll",
    () => {
      if (mode === "write" || mode === "pick") draw();
    },
    true,
  );
  idle();
  if (probe.pending) {
    note = { id: probe.pending };
    panel.hidden = false;
    toggle.hidden = true;
    showStatus({ status: "running" });
  }
})();
