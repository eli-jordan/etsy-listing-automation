import { useState } from "react";
import type { FollowUpKind } from "../../api/followUps";
import { watchSend, type NextAction } from "../../api/orders";
import { copyText } from "../../clipboard";
import { useIsPhone } from "../../phone/usePhone";
import { etsyConversationUrl, etsyOrderUrl } from "./links";

/** A message the seller sends on Etsy: a custom order's (its Next button names the message
 * the extension fills, if any, and `labels` are what picking another version could make it say),
 * or a follow-up's due message with its words and the buyer's name. */
export type Sending =
  | {
      part: "custom";
      receipt: number;
      message: NextAction["message"];
      label: string;
      labels?: readonly string[];
    }
  | { part: "follow_up"; receipt: number; message: FollowUpKind; words: string; name: string };

/** Where the seller is sending from. */
export interface SendingFrom {
  phone: boolean;
  /** The buyer's Etsy conversation, once the extension has read it. */
  conversation: number | null;
}

/**
 * How a send leaves the app. The app never sends on Etsy itself: the Chrome extension fills in
 * the message on the computer, and a phone can only copy the words and open Etsy's app. A
 * custom order's proof carries images the phone can't attach, so its send waits for the
 * computer.
 */
export interface HandOff {
  how: "open" | "copy_and_open" | "on_computer";
  label: string;
  /** Where it opens, in a new tab or Etsy's app; `null` when the computer sends it. */
  url: string | null;
  /** The words copied on the way, for a phone. */
  copies: string | null;
  /** What the seller reads before pressing. */
  before: string | null;
  /** What the seller reads once pressed, until the Next step moves on. */
  after: (copied: boolean) => string;
  /** The compact button's label once pressed, in the Orders list. */
  done: string;
}

const ON_COMPUTER =
  "Sending goes through the Etsy extension in Chrome, so it happens on your computer.";
const CUSTOM_OPENED =
  "Opened the order on Etsy in a new tab. Open the buyer's conversation from it to send the message; the status moves on when the app sees it sent.";
const STUDIO_ASSIST =
  "The Listings extension fills it into the Etsy conversation, and this moves on once you press Send there.";

function customHandOff(
  sending: Extract<Sending, { part: "custom" }>,
  { phone }: SendingFrom,
): HandOff {
  if (phone)
    return {
      how: "on_computer",
      label: "Send from your computer",
      url: null,
      copies: null,
      before: ON_COMPUTER,
      after: () =>
        `Ready on your computer: open this order there and press ${sending.label}. The extension fills in the Etsy message.`,
      done: "Ready on your computer",
    };
  return {
    how: "open",
    label: sending.label,
    url: etsyOrderUrl(sending.receipt, sending.message),
    copies: null,
    before: null,
    after: () => CUSTOM_OPENED,
    done: "Opened",
  };
}

function followUpHandOff(
  sending: Extract<Sending, { part: "follow_up" }>,
  { phone, conversation }: SendingFrom,
): HandOff {
  const { name } = sending;
  const linked = conversation !== null;
  if (phone) {
    // Etsy has no link that starts a conversation, so before the first message the order's
    // Message buyer button does.
    const before = linked
      ? `Copies the message and opens your conversation with ${name}. Paste it and send it; this moves on once the app reads the conversation.`
      : "Copies the message and opens the order on Etsy. Tap Message buyer, then paste and send it.";
    const paste = linked
      ? `Paste it into your conversation with ${name} and send it.`
      : "On the order, tap Message buyer, then paste it and send it.";
    return {
      how: "copy_and_open",
      label: "Copy & open in Etsy",
      url: linked ? etsyConversationUrl(conversation) : etsyOrderUrl(sending.receipt),
      copies: sending.words,
      before,
      after: (copied) =>
        copied ? `Copied. ${paste} This moves on once the app reads the conversation.` : before,
      done: "Copied",
    };
  }
  return {
    how: "open",
    label: "Send on Etsy",
    url: linked
      ? `${etsyConversationUrl(conversation)}#studio-assist=${sending.message}&order_id=${sending.receipt}`
      : etsyOrderUrl(sending.receipt, sending.message),
    copies: null,
    before: STUDIO_ASSIST,
    after: () =>
      linked
        ? `Opened the conversation with ${name}. Use the Listings extension to insert the message, then press Send.`
        : `Opened the order on Etsy. Open the conversation with ${name} and use the Listings extension to insert the message.`,
    done: "Opened on Etsy",
  };
}

/** Where a send opens, whether it copies first or waits for the computer, and what the seller
 * is told. */
export function etsyHandOff(sending: Sending, from: SendingFrom): HandOff {
  return sending.part === "custom" ? customHandOff(sending, from) : followUpHandOff(sending, from);
}

/**
 * A card's or the list's hand-off on this device. `told` is what to say now: `before` until
 * the button is pressed, then `after` until `step` (the Next step's title) changes, so a live
 * update to another step drops the note. `others` is what the button and `told` would say with
 * another of the sending's `labels`.
 */
export function useEtsyHandOff(
  sending: Sending,
  { conversation, step }: { conversation: number | null; step: string },
) {
  const phone = useIsPhone();
  const from = { phone, conversation };
  const handOff = etsyHandOff(sending, from);
  const [pressed, setPressed] = useState<{ step: string; copied: boolean } | null>(null);
  const done = pressed?.step === step ? pressed : null;
  const tell = ({ after, before }: HandOff) => (done ? after(done.copied) : before);
  const labels = sending.part === "custom" ? (sending.labels ?? []) : [];
  const others = labels.map((label) => {
    const other = etsyHandOff({ ...sending, label } as Sending, from);
    return { label: other.label, told: tell(other) };
  });
  const press = () => {
    if (handOff.copies !== null) {
      // Sent in Etsy's app, where the extension can't see it.
      void watchSend(sending.receipt);
      void copyText(handOff.copies).then((copied) => setPressed({ step, copied }));
    } else {
      if (handOff.url) window.open(handOff.url, "_blank", "noopener");
      setPressed({ step, copied: false });
    }
  };
  return {
    handOff,
    pressed: done !== null,
    told: tell(handOff),
    others,
    press,
  };
}

export type EtsyHandOff = ReturnType<typeof useEtsyHandOff>;
