// The ship-by hand-off against a synthetic order page whose menu and dialog open as Etsy's do,
// with the service worker faked at chrome.runtime.sendMessage.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import orderPage from "../etsy/fixtures/order-ship-by.html?raw";
import type { Replies, Request } from "../messages";
import { ShipByNotice } from "./ShipByNotice";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RECEIPT = 4271093384;
const DEC_28 = 1798498740;
const NOTE = "Hi Hannah, your shirt will now ship by Monday, December 28.";
const timing = { timeoutMs: 200, stepMs: 5 };

let asked: Request[];
let answers: Partial<{ [K in keyof Replies]: Replies[K] }>;
let pressedFor: (string | undefined)[];
let confirmed: string[];
let root: Root;
let notice: HTMLElement;

/** Etsy's side: the drawer's button fills its menu, and the menu's item opens the dialog. */
function etsy() {
  const clone = (id: string) =>
    document.querySelector<HTMLTemplateElement>(`#${id}`)!.content.cloneNode(true);
  document.body.addEventListener("click", (event) => {
    const el = event.target as HTMLElement;
    if (el.getAttribute("aria-label") === "Order actions") {
      pressedFor.push(el.dataset.order);
      document.querySelector("#drawer-menu")!.replaceChildren(clone("drawer-items"));
    } else if (el.getAttribute("role") === "menuitem") {
      pressedFor.push(el.dataset.order);
      document.querySelector("#wt-modal-container")!.replaceChildren(clone("dialog"));
    }
  });
  document.body.addEventListener("submit", (event) => {
    event.preventDefault();
    confirmed.push(date().value);
  });
}

const date = () => document.querySelector<HTMLSelectElement>("#shipByDate")!;
const note = () => document.querySelector<HTMLTextAreaElement>("#noteMessage")!;
const button = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
    (b) => b.textContent === name,
  )!;
const closeDialog = () => document.querySelector("#wt-modal-container")!.replaceChildren();
const settle = (ms = 40) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

async function handOff(to = DEC_28, props: Partial<Parameters<typeof ShipByNotice>[0]> = {}) {
  root = createRoot(notice);
  await act(async () =>
    root.render(<ShipByNotice receipt={RECEIPT} to={to} timing={timing} {...props} />),
  );
}

beforeEach(() => {
  document.body.replaceWith(document.createElement("body"));
  document.body.innerHTML = orderPage;
  asked = [];
  pressedFor = [];
  confirmed = [];
  answers = { shipByNote: { ok: true, note: NOTE } };
  vi.stubGlobal("chrome", {
    runtime: {
      sendMessage: vi.fn(async (request: Request) => {
        asked.push(request);
        return answers[request.type as keyof Replies] ?? { ok: true };
      }),
    },
  });
  etsy();
  notice = document.body.appendChild(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

describe("the ship-by hand-off", () => {
  it("fills this order's date and the seller's note, and leaves Etsy's button to the seller", async () => {
    const onFilled = vi.fn();
    const changed = vi.fn();
    document.body.addEventListener("change", changed);
    await handOff(DEC_28, { onFilled });

    await vi.waitFor(() => expect(notice.textContent).toContain("Filled in Monday, December 28"));
    expect(pressedFor).toEqual(["drawer", "drawer"]);
    expect(date().value).toBe(String(DEC_28));
    expect(changed).toHaveBeenCalled();
    expect(note().value).toBe(NOTE);
    expect(onFilled).toHaveBeenCalledOnce();
    expect(confirmed).toEqual([]);
    expect(asked).toEqual([{ type: "shipByNote", receipt: RECEIPT, to: DEC_28 }]);
  });

  it("tells the app the date the seller confirmed, once the dialog closes", async () => {
    await handOff();
    await vi.waitFor(() => expect(date().value).toBe(String(DEC_28)));
    await settle();
    date().value = "1799708340";
    button("Update and message buyer").click();
    await settle();
    expect(asked).toHaveLength(1);

    closeDialog();

    await vi.waitFor(() => expect(notice.textContent).toContain("Ship-by date moved to Monday, January 11"));
    expect(asked[1]).toEqual({ type: "shipByMoved", receipt: RECEIPT, to: 1799708340 });
  });

  it.each([
    ["cancelled", () => button("Cancel").click()],
    ["cancelled after Etsy refused it", () => {
      button("Update and message buyer").click();
      button("Cancel").click();
    }],
    ["escaped", () => {
      button("Update and message buyer").click();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    }],
  ])("reports nothing when the dialog is %s", async (_how, leave) => {
    await handOff();
    await vi.waitFor(() => expect(date().value).toBe(String(DEC_28)));
    await settle();
    leave();
    closeDialog();
    await settle();
    expect(asked.map((r) => r.type)).toEqual(["shipByNote"]);
  });

  it("keeps Etsy's note when the message is off, and says so when it didn't load", async () => {
    answers = { shipByNote: { ok: false, error: "The app isn't reachable. Is it running?" } };
    await handOff();
    await vi.waitFor(() => expect(notice.textContent).toContain("the note is Etsy's"));
    expect(note().value).toBe("Etsy's own note.");
    expect(date().value).toBe(String(DEC_28));
  });

  it("names the date to pick by hand when Etsy's page isn't the one it knows", async () => {
    document.querySelectorAll('[aria-label="Order actions"]').forEach((el) => el.remove());
    await handOff();
    await vi.waitFor(() => expect(notice.textContent).toContain("pick Monday, December 28 yourself"));
  });

  it("never opens another order's menu", async () => {
    document.querySelector("aside")!.remove();
    document.querySelectorAll(".order-row")[1]!.remove();
    await handOff();
    await vi.waitFor(() => expect(notice.textContent).toContain("The order's menu wasn't found"));
    expect(pressedFor).toEqual([]);
  });

  it("picks no date when Etsy doesn't offer the one asked for", async () => {
    await handOff(DEC_28 + 3 * 86_400);
    await vi.waitFor(() => expect(notice.textContent).toContain("Etsy doesn't offer that date"));
    expect(date().value).toBe("1797461940");
    expect(note().value).toBe("Etsy's own note.");
  });
});
