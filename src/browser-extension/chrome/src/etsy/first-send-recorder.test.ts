// The recorder's side of a drawer send, on the fake order page: what it keeps of what Etsy shows
// once Send is pressed, without the words.
import { afterEach, describe, expect, it } from "vitest";
import { DRAWER_STATE_MS, fakeOrderPage, type FakeEtsy } from "./fake-etsy";
import { RECORDING_KEY, recordDrawerSends, type Recording } from "./first-send-recorder";
import { fill, waitFor } from "./page";

let etsy: FakeEtsy;
let stop = () => {};
afterEach(() => {
  stop();
  etsy?.stop();
  localStorage.clear();
});

const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === name)!;
const recordings = () => JSON.parse(localStorage.getItem(RECORDING_KEY) ?? "[]") as Recording[];

describe("recording a drawer send", () => {
  it("keeps what Etsy showed after the press, as a first message, without the words", async () => {
    etsy = fakeOrderPage();
    stop = recordDrawerSends(document);
    button("Message buyer").click();
    const box = document.querySelector<HTMLTextAreaElement>("textarea")!;
    fill(box, "Hi Hannah, your proof is ready");
    await new Promise((resolve) => setTimeout(resolve, DRAWER_STATE_MS * 3)); // Etsy takes the words

    button("Send").click();
    await waitFor(() => (recordings()[0]?.snapshots.some((s) => s.notesWithTheWords > 0) ? true : null), { timeoutMs: 1000, stepMs: 20 });

    const [recording] = recordings();
    expect(recording?.first).toBe(true);
    expect(recording?.snapshots[0]).toMatchObject({ box: true, boxEmpty: false, sendDisabled: false, conversationLink: false });
    expect(recording?.snapshots.at(-1)).toMatchObject({ box: false, notesWithTheWords: 1, conversationLink: true });
    expect(localStorage.getItem(RECORDING_KEY)).not.toContain("Hannah");
  });

  it("ignores the presses of other buttons", () => {
    etsy = fakeOrderPage();
    stop = recordDrawerSends(document);
    button("Message buyer").click();

    expect(recordings()).toEqual([]);
  });
});
