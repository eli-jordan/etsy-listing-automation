"""What the browser of a test can do with a clip, asked on a page with none of the app's code."""

from __future__ import annotations

import sys
from dataclasses import dataclass

from playwright.sync_api import BrowserContext

ASK = """async url => {
  const wait = ms => new Promise(done => setTimeout(done, ms));
  const made = () => {
    const clip = document.createElement('video');
    clip.muted = clip.playsInline = true;
    return clip;
  };
  const loaded = (clip, ...events) => new Promise((done, fail) => {
    clip.addEventListener('error', () => fail(new Error(`the clip failed: ${clip.error.message}`)));
    setTimeout(() => fail(new Error(`no ${events} of the clip`)), 30000);
    for (const event of events) clip.addEventListener(event, done, { once: true });
  });
  const becomes = async is => {
    for (let times = 0; times < 100; times += 1) {
      if (is()) return true;
      await wait(100);
    }
    return false;
  };

  const still = made();
  still.preload = 'metadata';
  let there = loaded(still, 'loadedmetadata');
  still.src = url;
  await there;
  there = loaded(still, 'seeked');
  still.currentTime = 0.5;
  await there;
  const draws = await becomes(() => {
    const canvas = document.createElement('canvas');
    const pen = canvas.getContext('2d');
    pen.drawImage(still, 0, 0, canvas.width, canvas.height);
    return pen.getImageData(0, 0, 1, 1).data[3] > 0;
  });

  const plays = async loop => {
    const playing = made();
    Object.assign(playing, { autoplay: true, controls: true, loop, preload: 'metadata' });
    document.body.append(playing);
    playing.src = `${url}#t=0.5`;
    const does = await becomes(() => playing.currentTime > 0.6);
    playing.remove();
    return does;
  };
  return { draws, plays: await plays(false), loops: await plays(true) };
}"""


@dataclass(frozen=True)
class ClipPowers:
    draws: bool
    """A paused clip can be drawn on a canvas after a seek."""
    plays: bool
    """A muted clip plays on by itself from half a second in."""
    loops: bool
    """It does so set to start over at its end, as the page's clips are."""


def ask_clip_powers(context: BrowserContext, server: str, clip: str, *, webkit: bool) -> ClipPowers:
    """WebKit on Linux plays through GStreamer. It gives no frame of a paused clip, and once a clip
    with `loop` seeks while it plays, to its start at half a second or back from its end, it goes on
    seeking to 0 for good. Without `loop` it plays the same clip. Chromium, and WebKit on a Mac, do
    all of it, so a *no* from them is a fault."""
    page = context.new_page()
    empty = f"{server}/empty"
    page.route(empty, lambda route: route.fulfill(content_type="text/html", body="<body></body>"))
    page.goto(empty)
    powers = ClipPowers(**page.evaluate(ASK, f"{server}{clip}"))
    page.close()
    assert powers.plays, f"{powers}"
    if not webkit or sys.platform == "darwin":
        assert powers == ClipPowers(draws=True, plays=True, loops=True), f"{powers}"
    return powers
