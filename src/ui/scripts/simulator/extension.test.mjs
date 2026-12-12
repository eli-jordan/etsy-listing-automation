import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join, resolve, basename } from "node:path";
import { chromium } from "playwright-core";
import { frontend } from "./frontend.mjs";
import { fakeT3 } from "./fake-t3.mjs";
import { Session } from "./session.mjs";
import { annotations } from "./bridge.mjs";

test(
  "Chrome picks without navigating, sends once and sees hot CSS without losing page state",
  {
    skip:
      !existsSync(chromium.executablePath()) &&
      "Install Playwright Chromium to run the extension journey",
    timeout: 60000,
  },
  async (t) => {
    const backend = createServer((_req, res) =>
      res.end('{"simulator":true,"conversations":[]}'),
    ).listen(0, "127.0.0.1");
    await once(backend, "listening");
    t.after(() => backend.close());
    const { calls, url, home } = await fakeT3(t);
    const server = await frontend(0, backend.address().port, [
      annotations(
        () =>
          new Session({
            endpoint: new URL(url + "/mcp"),
            home,
            checkout: process.cwd(),
          }),
      ),
    ]);
    t.after(() => server.close());
    const extension = resolve("../browser-extension/annotations");
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      args: ["--disable-extensions-except=" + extension, "--load-extension=" + extension],
    });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const base = "http://127.0.0.1:" + server.httpServer.address().port;
    await page.goto("http://127.0.0.1:" + backend.address().port);
    assert.equal(await page.locator("simulator-annotations").count(), 0);
    await page.goto(base + "/messages");
    const target = page.getByText("New buyer purchase").first();
    await target.waitFor();
    const widget = page.locator("simulator-annotations");
    await widget.waitFor();
    await page.keyboard.press("Alt+Shift+A");
    await target.click();
    await page.waitForSelector('simulator-annotations[aria-label="Describe the change"]');
    assert.equal(page.url(), base + "/messages");
    await page.keyboard.type("Make this larger");
    await page.keyboard.press("Control+Enter");
    await page.waitForSelector('simulator-annotations[aria-label="Edit complete"]');
    const sent = calls.filter((call) => call.name === "t3_thread_launch");
    assert.equal(sent.length, 1);
    const { message } = sent[0].args;
    assert.match(message, /Make this larger/);
    assert.match(message, /a\.btn/);
    assert.match(message, /Simulator\.tsx/);
    const dir = await mkdtemp(resolve("annotation-hot-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    await writeFile(join(dir, "index.html"), '<link rel="stylesheet" href="./style.css"><input>');
    await writeFile(join(dir, "style.css"), "body { color: red }");
    await page.goto(base + "/" + basename(dir) + "/index.html");
    await page.locator("input").fill("still here");
    await writeFile(join(dir, "style.css"), "body { color: blue }");
    await page.waitForFunction(() => getComputedStyle(document.body).color === "rgb(0, 0, 255)");
    assert.equal(await page.locator("input").inputValue(), "still here");
  },
);
