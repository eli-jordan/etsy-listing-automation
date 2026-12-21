import { useState, type ReactNode } from "react";
import { useIsPhone } from "../../phone/usePhone";
import {
  Drafting,
  reviewLabel,
  scrollToOutgoing,
  type MessageKind,
  type ShipByDraft,
} from "./review";

/** Keeps the ship-by note the order page's cards put at the timeline's end. */
export function ReviewProvider({ children }: { children: ReactNode }) {
  const [shipBy, review] = useState<ShipByDraft | null>(null);
  return <Drafting.Provider value={{ shipBy, review }}>{children}</Drafting.Provider>;
}

/** The Next card's main button, to the message at the timeline's end: liquid glass on a
 * phone, the app's own on a computer. */
export function ReviewButton({
  kind,
  disabled,
  onPress = scrollToOutgoing,
}: {
  kind: MessageKind | null | undefined;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const phone = useIsPhone();
  return (
    <button
      type="button"
      className={`btn w-full justify-center ${phone ? "btn-glass min-h-[48px] text-base" : "btn-primary"}`}
      disabled={disabled}
      onClick={() => onPress()}
    >
      {reviewLabel(kind)} ↓
    </button>
  );
}
