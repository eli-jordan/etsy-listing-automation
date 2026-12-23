import { useState, type ReactNode } from "react";
import { useIsPhone } from "../../phone/usePhone";
import { Steady } from "./Steady";
import { Drafting, scrollToOutgoing, type ShipByDraft } from "./review";

/** Keeps the ship-by note the order page's cards put at the timeline's end. */
export function ReviewProvider({ children }: { children: ReactNode }) {
  const [shipBy, review] = useState<ShipByDraft | null>(null);
  return <Drafting.Provider value={{ shipBy, review }}>{children}</Drafting.Provider>;
}

/** The Next card's main button, to the message at the timeline's end, in the words the server
 * gave it: liquid glass on a phone, the app's own on a computer. `others` is what picking
 * another version would make it say; `error` says why a message the seller approved didn't
 * go. */
export function ReviewButton({
  label,
  others = [],
  error,
  disabled,
  onPress = scrollToOutgoing,
}: {
  label: string;
  others?: readonly string[];
  error?: string | null;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const phone = useIsPhone();
  return (
    <>
      <button
        type="button"
        className={`btn w-full justify-center ${phone ? "btn-glass min-h-[48px] text-base" : "btn-primary"}`}
        disabled={disabled}
        onClick={() => onPress()}
      >
        <Steady text={`${label} ↓`} others={others.map((other) => `${other} ↓`)} />
      </button>
      {error && <p className="m-0 text-sm text-danger">{error}</p>}
    </>
  );
}
