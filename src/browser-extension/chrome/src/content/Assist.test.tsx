// The reply-box assist against the conversation fixture, with the service worker faked at
// chrome.runtime.sendMessage. Etsy's own upload can't run in jsdom, so inserting is covered
// with a message that has no images (page.test.ts covers the attachments).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionOrder } from "../api";
import conversation from "../etsy/fixtures/conversation.html?raw";
import { readThread } from "../etsy/page";
import type { Replies, Request } from "../messages";
import { Assist } from "./Assist";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RECEIPT = 4271093384;
const ORDER: ExtensionOrder = {
  receipt: RECEIPT,
  status: "silent",
  label: "Proof sent",
  group: "waiting",
  next: "Remind Hannah about the proof",
  order_url: `/orders/${RECEIPT}`,
  state: "message_ready",
  message: { kind: "reminder", text: "Hi Hannah, just checking in on the proof.\nAny thoughts?" },
  attachments: [],
  reply: null,
};
type Sent = { id: string; kind: "reminder" | null }[];

let asked: Request[];
let sent: Sent;
let answers: Partial<{ [K in keyof Replies]: Replies[K] }>;
let root: Root;
let tray: HTMLElement;
let chip: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = conversation;
  asked = [];
  sent = [];
  answers = { order: { ok: true, order: ORDER, appUrl: "http://localhost:8000", updated: false } };
  vi.stubGlobal("chrome", {
    runtime: {
      sendMessage: vi.fn(async (request: Request) => {
        asked.push(request);
        if (request.type === "captured" || request.type === "insertStarted") {
          return { ok: true, report: { recorded: [], sent, notCustom: false } };
        }
        return answers[request.type as keyof Replies] ?? { ok: true };
      }),
    },
  });
  tray = document.body.appendChild(document.createElement("div"));
  chip = document.querySelector(".create-custom-order-divider")!.insertAdjacentElement("beforebegin", document.createElement("span")) as HTMLElement;
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function settle() {
  for (let i = 0; i < 5; i++) await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
}

async function show(chipRoot: HTMLElement | null = chip) {
  root = createRoot(tray);
  act(() => root.render(<Assist receipt={RECEIPT} chipRoot={chipRoot} />));
  await settle();
}

const button = (scope: HTMLElement, label: string | RegExp) =>
  [...scope.querySelectorAll("button")].find((b) =>
    typeof label === "string" ? b.textContent?.trim() === label : label.test(b.getAttribute("aria-label") ?? b.textContent ?? ""),
  )!;
const box = () => document.querySelector<HTMLTextAreaElement>("textarea")!;

describe("the reply-box assist", () => {
  it("names the order's status on the chip and opens the tray with what Insert fills", async () => {
    await show();

    const toggle = chip.querySelector("button")!;
    expect(toggle.textContent).toContain("Proof sent");
    expect(toggle.className).toContain("sa-chip--waiting");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(tray.textContent).toContain("Remind Hannah about the proof");
    expect(tray.textContent).toContain("just checking in on the proof");
    expect(asked.map((r) => r.type).slice(0, 2)).toEqual(["captured", "order"]); // opening captures first

    act(() => toggle.click());
    expect(tray.querySelector(".sa-tray")).toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("inserts the message, reports each step, and undoes it", async () => {
    await show();

    await act(async () => button(tray, "Insert message").click());
    await settle();

    expect(box().value).toBe(ORDER.message!.text);
    const steps = asked.map((r) => r.type).filter((t) => t.startsWith("insert"));
    expect(steps).toEqual(["insertStarted", "insertEnded"]);
    expect(asked.find((r) => r.type === "insertEnded")).toEqual({ type: "insertEnded", receipt: RECEIPT, kind: "reminder", ok: true });
    expect(tray.querySelector(".sa-strip--ok")!.textContent).toContain("Added to your reply");
    expect(chip.textContent).toContain("Message in reply");

    act(() => button(tray, "Undo").click());
    await settle();

    expect(box().value).toBe("");
    expect(asked.at(-1)).toEqual({ type: "undone", receipt: RECEIPT });
    expect(tray.querySelector(".sa-tray")).not.toBeNull();
  });

  it("claims no send for older seller messages a capture logs, with or without a kind", async () => {
    const older = readThread(document, new Date())!.find((m) => m.sender === "seller")!;
    sent = [{ id: "seller-from-nov-8", kind: null }, { id: older.id, kind: "reminder" }];
    await show();

    expect(tray.textContent).not.toContain("Sent");
    expect(tray.querySelector(".sa-tray")).not.toBeNull();
  });

  it("captures earlier correspondence as Etsy loads it without an insert", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    await show();
    const list = document.querySelector(".scrolling-message-list")!;
    const earlier = document.createElement("div");
    earlier.innerHTML = '<span class="screen-reader-only">Message:</span><p>An older message</p>';
    list.prepend(earlier);
    await act(() => vi.advanceTimersByTimeAsync(2000));

    const photo = document.createElement("div");
    photo.innerHTML = '<div id="emoji-reaction-bubble-987"><img src="https://i.etsystatic.com/test.jpg"></div>';
    list.prepend(photo);
    await act(() => vi.advanceTimersByTimeAsync(2000));

    const captures = asked.filter((request) => request.type === "captured");
    expect(captures).toHaveLength(3);
    expect(captures[1]!.messages[0]!.text).toBe("An older message");
    expect(captures[2]!.messages[0]!.attachments).toEqual(["https://i.etsystatic.com/test.jpg"]);
  });

  it("says the inserted message was sent once a capture finds it after the page opened", async () => {
    sent = [{ id: "seller-new", kind: "reminder" }];
    await show();

    expect(tray.querySelector(".sa-strip")!.textContent).toMatch(/Sent .+ and logged in the app/);
  });

  it("refuses to insert over text the seller already typed", async () => {
    box().value = "my own words";
    await show();

    await act(async () => button(tray, "Insert message").click());
    await settle();

    expect(tray.querySelector('[role="alert"]')!.textContent).toContain("already has text");
    expect(box().value).toBe("my own words");
  });

  it("shows the buyer's captured reply and how the app read it", async () => {
    answers.order = {
      ok: true,
      appUrl: "http://localhost:8000",
      updated: false,
      order: {
        ...ORDER,
        status: "awaiting_review",
        label: "Review revision",
        group: "needs_you",
        next: "Review revision 1",
        state: "reply_captured",
        message: null,
        reply: { message_id: "m1", text: "Can her eyes be greener?", classification: "changes", action: null },
      },
    };
    await show();

    expect(chip.querySelector("button")!.className).toContain("sa-chip--needs");
    expect(tray.textContent).toContain("Can her eyes be greener?");
    expect(tray.textContent).toContain("Changes requested");

    act(() => button(tray, "Open order in app").click());
    expect(asked.at(-1)).toEqual({ type: "openApp", path: `/orders/${RECEIPT}` });
  });

  it("says when the app can't be reached, and tries again", async () => {
    answers.order = { ok: false, error: "The app isn't reachable. Is it running?", notCustom: false, appUrl: "http://localhost:8000" };
    await show();

    expect(chip.textContent).toContain("Not connected");
    expect(tray.textContent).toContain("Can't reach the app at localhost:8000");

    act(() => button(tray, "Try again").click());
    expect(asked.at(-1)).toEqual({ type: "order", receipt: RECEIPT });
  });

  it("stays out of a conversation whose order isn't custom", async () => {
    answers.order = { ok: false, error: "not custom", notCustom: true, appUrl: "http://localhost:8000" };
    await show();

    expect(tray.textContent).toBe("");
    expect(chip.textContent).toBe("");
  });

  it("floats as one panel when there is no chip slot in Etsy's reply box", async () => {
    await show(null);

    const panel = tray.querySelector(".sa-floating")!;
    expect(panel.querySelector(".sa-chip")!.textContent).toContain("Proof sent");
    expect(panel.textContent).toContain("Insert message");
    expect(chip.textContent).toBe("");
  });
});
