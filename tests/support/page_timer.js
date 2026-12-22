// Installed by page_timer.py before a page's own scripts, as `window.timer`.
(() => {
  const GIVE_UP_MS = 30_000;
  const QUIET_MS = 500;
  const watching = new Set();
  const shifts = [];
  const longTasks = [];
  let changedAt = 0;
  let pressedAt = 0;
  let pressed = Promise.reject(new Error("nothing was pressed"));
  pressed.catch(() => {});

  const changed = () => {
    changedAt = performance.now();
    for (const look of [...watching]) look(2);
  };
  new MutationObserver(changed).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  document.addEventListener("load", changed, true);
  new PerformanceObserver((list) => {
    shifts.push(...list.getEntries());
    changedAt = performance.now();
  }).observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((list) =>
    longTasks.push(...list.getEntries()),
  ).observe({
    type: "longtask",
    buffered: true,
  });

  /** The second frame after a result starts once the first, which holds it, has been painted. */
  async function painted(frames) {
    for (let left = frames; left > 0; left -= 1)
      await new Promise(requestAnimationFrame);
    return performance.now();
  }

  /** When the next frame has been drawn. The frame after it can start later, behind other work. */
  async function drawn() {
    await new Promise(requestAnimationFrame);
    await new Promise((next) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = next;
      port2.postMessage(null);
    });
    return performance.now();
  }

  /** When the document's first text or picture was painted. */
  const firstPaint = new Promise((done) => {
    const look = () => {
      if (!document.body?.textContent.trim() && document.images.length === 0)
        return;
      watching.delete(look);
      done(drawn());
    };
    watching.add(look);
  });

  /** Every picture asked for at the size the pages show large has loaded and is decoded. */
  function picturesShown() {
    const large = [...document.images].filter((image) =>
      /[?&](editor=1|scale=editor)/.test(image.src),
    );
    if (!large.every((image) => image.complete && image.naturalWidth > 0))
      return false;
    return Promise.all(large.map((image) => image.decode()));
  }

  /** Waits for the next click or key, then times each mark: a name and an expression that is
   * true, or a promise, once its result is in the document. */
  function arm(marks) {
    const left = new Map(
      Object.entries(marks).map(([name, source]) => [
        name,
        new Function(`return (${source})`),
      ]),
    );
    const early = [...left]
      .filter(([, there]) => there())
      .map(([name]) => name);
    if (early.length > 0)
      throw new Error(`there before the press: ${early.join(", ")}`);
    pressed = new Promise((resolve, reject) => {
      const times = {};
      const names = [...left.keys()];
      let look = () => {};
      // Focus, for one, changes no element, so every frame looks too. It is itself the first.
      const everyFrame = () => {
        look(1);
        if (watching.has(look)) requestAnimationFrame(everyFrame);
      };
      const stop = () => {
        clearTimeout(timer);
        watching.delete(look);
      };
      const timer = setTimeout(() => {
        stop();
        reject(
          new Error(
            `never came: ${names.filter((name) => !(name in times)).join(", ")}`,
          ),
        );
      }, GIVE_UP_MS);
      const settle = async (name, found, frames) => {
        await found;
        times[name] = (await painted(frames)) - pressedAt;
        if (names.every((each) => each in times)) {
          stop();
          resolve(times);
        }
      };
      look = (frames) => {
        for (const [name, there] of left) {
          const found = there();
          if (!found) continue;
          left.delete(name);
          settle(name, found, frames).catch(reject);
        }
      };
      const onPress = () => {
        window.removeEventListener("click", onPress, true);
        window.removeEventListener("keydown", onPress, true);
        // Not the event's own time: the browser process stamps that, and its clock can run
        // tens of milliseconds behind the page's.
        pressedAt = performance.now();
        watching.add(look);
        requestAnimationFrame(everyFrame);
      };
      window.addEventListener("click", onPress, true);
      window.addEventListener("keydown", onPress, true);
    });
    pressed.catch(() => {});
  }

  /** Once the page has loaded and nothing in it has changed for half a second. */
  function quiet() {
    const from = performance.now();
    return new Promise((done) => {
      const check = () => {
        const still = performance.now() - Math.max(from, changedAt) >= QUIET_MS;
        const loading =
          document.readyState !== "complete" ||
          document.fonts.status !== "loaded" ||
          [...document.images].some(
            (image) => !image.complete && image.loading !== "lazy",
          );
        if (still && !loading) done();
        else setTimeout(check, 50);
      };
      check();
    });
  }

  window.timer = {
    arm,
    firstPaint,
    quiet,
    picturesShown,
    pressed: () => pressed,
    /** Milliseconds between two frames, over a dozen of them. */
    async frame() {
      const from = await painted(1);
      return ((await painted(12)) - from) / 12;
    },
    /** Every shift since the last press, or since the page began. The browser marks those just
     * after a press as expected; they move the page all the same, so they count. */
    layoutShift: () =>
      shifts
        .filter((shift) => shift.startTime >= pressedAt)
        .reduce((sum, { value }) => sum + value, 0),
    now: () => performance.now(),
    /** The longest since `from`, or 0: the browser reports only those of 50 ms and more. */
    longestTask: (from) =>
      Math.max(
        0,
        ...longTasks
          .filter((task) => task.startTime >= from)
          .map(({ duration }) => duration),
      ),
    reload() {
      const asked = performance.now();
      location.reload();
      return asked;
    },
    async request(path) {
      const from = performance.now();
      const answer = await fetch(path, { cache: "no-store" });
      await answer.blob();
      if (!answer.ok) throw new Error(`${path} answered ${answer.status}`);
      return performance.now() - from;
    },
  };
})();
