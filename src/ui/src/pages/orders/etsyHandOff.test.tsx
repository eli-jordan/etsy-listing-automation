import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as orders from "../../api/orders";
import * as clipboard from "../../clipboard";
import { onPhone } from "../../test/touch";
import { etsyHandOff, type Sending, useEtsyHandOff } from "./etsyHandOff";

const RECEIPT = 4271093384;
const CONVERSATION = 1489203317;

const CUSTOM: Sending = {
  part: "custom",
  receipt: RECEIPT,
  message: "proof",
  label: "Send proof for approval",
};
const FOLLOW_UP: Sending = {
  part: "follow_up",
  receipt: RECEIPT,
  message: "shipped",
  words: "Hi Meagan,",
  name: "Meagan",
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("etsyHandOff", () => {
  it.each([
    {
      sending: CUSTOM,
      phone: true,
      conversation: CONVERSATION,
      how: "on_computer",
      label: "Send from your computer",
      url: null,
      copies: null,
      before: "Sending goes through the Etsy extension in Chrome, so it happens on your computer.",
      after:
        "Ready on your computer: open this order there and press Send proof for approval. The extension fills in the Etsy message.",
      done: "Ready on your computer",
    },
    {
      sending: CUSTOM,
      phone: true,
      conversation: null,
      how: "on_computer",
      label: "Send from your computer",
      url: null,
      copies: null,
      before: "Sending goes through the Etsy extension in Chrome, so it happens on your computer.",
      after:
        "Ready on your computer: open this order there and press Send proof for approval. The extension fills in the Etsy message.",
      done: "Ready on your computer",
    },
    {
      sending: CUSTOM,
      phone: false,
      conversation: CONVERSATION,
      how: "open",
      label: "Send proof for approval",
      url: `https://www.etsy.com/your/orders/sold?order_id=${RECEIPT}#studio-assist=proof`,
      copies: null,
      before: null,
      after:
        "Opened the order on Etsy in a new tab. Open the buyer's conversation from it to send the message; the status moves on when the app sees it sent.",
      done: "Opened",
    },
    {
      sending: CUSTOM,
      phone: false,
      conversation: null,
      how: "open",
      label: "Send proof for approval",
      url: `https://www.etsy.com/your/orders/sold?order_id=${RECEIPT}#studio-assist=proof`,
      copies: null,
      before: null,
      after:
        "Opened the order on Etsy in a new tab. Open the buyer's conversation from it to send the message; the status moves on when the app sees it sent.",
      done: "Opened",
    },
    {
      sending: FOLLOW_UP,
      phone: true,
      conversation: CONVERSATION,
      how: "copy_and_open",
      label: "Copy & open in Etsy",
      url: `https://www.etsy.com/messages/${CONVERSATION}`,
      copies: "Hi Meagan,",
      before:
        "Copies the message and opens your conversation with Meagan. Paste it and send it; this moves on once the app reads the conversation.",
      after:
        "Copied. Paste it into your conversation with Meagan and send it. This moves on once the app reads the conversation.",
      done: "Copied",
    },
    {
      sending: FOLLOW_UP,
      phone: true,
      conversation: null,
      how: "copy_and_open",
      label: "Copy & open in Etsy",
      url: `https://www.etsy.com/your/orders/sold?order_id=${RECEIPT}`,
      copies: "Hi Meagan,",
      before:
        "Copies the message and opens the order on Etsy. Tap Message buyer (or Reply), then paste and send it.",
      after:
        "Copied. On the order, tap Message buyer (or Reply), then paste it and send it. This moves on once the app reads the conversation.",
      done: "Copied",
    },
    {
      sending: FOLLOW_UP,
      phone: false,
      conversation: CONVERSATION,
      how: "open",
      label: "Send on Etsy",
      url: `https://www.etsy.com/messages/${CONVERSATION}#studio-assist=shipped&order_id=${RECEIPT}`,
      copies: null,
      before:
        "The Listings extension fills it into the Etsy conversation, and this moves on once you press Send there.",
      after:
        "Opened the conversation with Meagan. Use the Listings extension to insert the message, then press Send.",
      done: "Opened on Etsy",
    },
    {
      sending: FOLLOW_UP,
      phone: false,
      conversation: null,
      how: "open",
      label: "Send on Etsy",
      url: `https://www.etsy.com/your/orders/sold?order_id=${RECEIPT}#studio-assist=shipped`,
      copies: null,
      before:
        "The Listings extension fills it into the Etsy conversation, and this moves on once you press Send there.",
      after:
        "Opened the order on Etsy. Open the conversation with Meagan and use the Listings extension to insert the message.",
      done: "Opened on Etsy",
    },
  ])(
    "$sending.part on a phone: $phone, conversation $conversation → $how",
    ({ sending, phone, conversation, after, ...expected }) => {
      const handOff = etsyHandOff(sending, { phone, conversation });

      expect(handOff).toMatchObject(expected);
      expect(handOff.after(true)).toBe(after);
    },
  );

  it("opens the order with no message named when the seller writes the reply", () => {
    const handOff = etsyHandOff(
      { ...CUSTOM, message: null, label: "Answer on Etsy" },
      { phone: false, conversation: null },
    );

    expect(handOff.url).toBe(`https://www.etsy.com/your/orders/sold?order_id=${RECEIPT}`);
  });

  it("keeps saying what to do on a phone when the copy failed", () => {
    const handOff = etsyHandOff(FOLLOW_UP, { phone: true, conversation: null });

    expect(handOff.after(false)).toBe(handOff.before);
  });
});

describe("useEtsyHandOff", () => {
  it("opens the URL in a new tab, and keeps the note until the step moves on", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const watch = vi.spyOn(orders, "watchSend").mockResolvedValue(null);
    const { result, rerender } = renderHook(
      ({ step }) => useEtsyHandOff(FOLLOW_UP, { conversation: null, step }),
      { initialProps: { step: "Send Meagan the shipped note" } },
    );

    act(() => result.current.press());

    expect(open).toHaveBeenCalledWith(result.current.handOff.url, "_blank", "noopener");
    expect(result.current.pressed).toBe(true);
    expect(result.current.told).toMatch(/^Opened the order on Etsy/);
    expect(watch).not.toHaveBeenCalled();

    rerender({ step: "Send Meagan the delivered note" });
    expect(result.current.pressed).toBe(false);
    expect(result.current.told).toBe(result.current.handOff.before);
  });

  it("copies the words on a phone and has the extension watch for the send", async () => {
    onPhone();
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const copy = vi.spyOn(clipboard, "copyText").mockResolvedValue(true);
    const watch = vi.spyOn(orders, "watchSend").mockResolvedValue(null);
    const { result } = renderHook(() =>
      useEtsyHandOff(FOLLOW_UP, { conversation: CONVERSATION, step: "Send" }),
    );

    await act(async () => result.current.press());

    expect(copy).toHaveBeenCalledWith("Hi Meagan,");
    expect(watch).toHaveBeenCalledWith(RECEIPT);
    expect(open).not.toHaveBeenCalled();
    expect(result.current.told).toMatch(/^Copied\./);
  });
});
