// Loaded by test_style_snapshot.py into the page: settled() polls until the screen is still,
// snapshot() returns every element's computed style as its differences from a blank document's.
// countRequests() runs before the app's own scripts, so settled() can wait out its fetches.

function countRequests() {
  const fetch = window.fetch.bind(window);
  window.__requests = 0;
  window.fetch = (...args) => {
    window.__requests += 1;
    return fetch(...args).finally(() => {
      window.__requests -= 1;
    });
  };
}

function settled() {
  const state = (window.__styleSnapshot ??= { last: performance.now(), observer: null });
  if (!state.observer) {
    state.observer = new MutationObserver((records) => {
      state.last = performance.now();
      const target = records[0].target;
      state.mutated = target.nodeType === 1 ? target.outerHTML.slice(0, 200) : String(target.textContent).slice(0, 200);
    });
    state.observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
  }
  for (const animation of document.getAnimations()) {
    const iterations = animation.effect?.getTiming().iterations ?? 1;
    if (iterations === Infinity) {
      animation.pause();
      animation.currentTime = 0;
    } else if (animation.playState !== "finished") {
      // Finishing it fires the app's end handlers, which may change the screen: wait them out.
      animation.finish();
      state.last = performance.now();
    }
  }
  const loading = [...document.images].find((image) => !image.complete && image.loading !== "lazy");
  state.waiting =
    window.__requests > 0
      ? "requests"
      : document.fonts.status !== "loaded"
      ? "fonts"
      : loading
        ? `image ${loading.currentSrc || loading.src}`
        : "mutations";
  if (state.waiting !== "mutations") return false;
  return performance.now() - state.last > 500;
}

function snapshot() {
  const frame = document.createElement("iframe");
  frame.setAttribute("data-style-snapshot", "");
  frame.style.cssText = "position:absolute;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(frame);
  const blank = frame.contentDocument;
  const defaults = new Map();

  function asObject(style) {
    const out = {};
    for (let i = 0; i < style.length; i++) {
      const name = style[i];
      out[name] = style.getPropertyValue(name);
    }
    return out;
  }

  function defaultsFor(element, pseudo) {
    const key = `${element.namespaceURI}|${element.localName}|${pseudo ?? ""}`;
    if (!defaults.has(key)) {
      const probe = blank.createElementNS(element.namespaceURI, element.localName);
      blank.body.appendChild(probe);
      defaults.set(key, asObject(frame.contentWindow.getComputedStyle(probe, pseudo)));
      probe.remove();
    }
    return defaults.get(key);
  }

  const styles = [];
  const ids = new Map();
  function intern(style, base) {
    const changed = {};
    for (let i = 0; i < style.length; i++) {
      const name = style[i];
      const value = style.getPropertyValue(name);
      if (base[name] !== value) changed[name] = value;
    }
    const text = JSON.stringify(changed);
    if (!ids.has(text)) {
      ids.set(text, styles.length);
      styles.push(changed);
    }
    return ids.get(text);
  }

  function pseudoStyle(element, pseudo) {
    const style = getComputedStyle(element, pseudo);
    const content = style.getPropertyValue("content");
    if (pseudo !== "::placeholder" && (content === "none" || content === "normal")) return null;
    return intern(style, defaultsFor(element, pseudo));
  }

  const elements = {};
  const classes = new Set();
  let focused = null;
  function walk(element, key) {
    if (element === frame) return;
    if (element === document.activeElement) focused = key;
    for (const name of element.classList) classes.add(name);
    elements[key] = [
      intern(getComputedStyle(element), defaultsFor(element, null)),
      pseudoStyle(element, "::before"),
      pseudoStyle(element, "::after"),
      element.localName === "input" || element.localName === "textarea"
        ? pseudoStyle(element, "::placeholder")
        : null,
    ];
    let index = 0;
    for (const child of element.children) {
      index += 1;
      walk(child, `${key}>${child.localName}:${index}`);
    }
  }
  walk(document.body, "body");
  frame.remove();
  // Not compared: which classes the screen used, so a stylesheet's rules can be checked
  // for a state that shows them before they are rewritten.
  return { elements, styles, focused, classes: [...classes].sort() };
}
