import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { useModal } from "../../../hooks/useModal";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import { useIsPhone } from "../../../phone/usePhone";

function navigate(event: KeyboardEvent<HTMLDivElement>) {
  event.stopPropagation();
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const choices = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
  ];
  if (!choices.length) return;
  event.preventDefault();
  const at = choices.indexOf(document.activeElement as HTMLButtonElement);
  choices[
    (at + (event.key === "ArrowDown" ? 1 : choices.length - 1) + choices.length) % choices.length
  ]?.focus();
}

interface PickerProps {
  label: string;
  style: CSSProperties;
  onClose: () => void;
  children: ReactNode;
}

/** A value's choices: a popup fixed beside its control, or on a phone a sheet of its own. */
export function Picker(props: PickerProps) {
  if (!useIsPhone()) return <PickerPopup {...props} />;
  return (
    <PhoneSheet title={props.label} onClose={props.onClose} className="layer-values">
      {props.children}
    </PhoneSheet>
  );
}

function PickerPopup({ label, style, onClose, children }: PickerProps) {
  const popup = useRef<HTMLDivElement>(null);
  useModal(popup, onClose);
  useEffect(() => {
    popup.current?.querySelector<HTMLElement>("input, button")?.focus();
  }, []);
  return (
    <div
      ref={popup}
      role="dialog"
      aria-label={label}
      style={style}
      onKeyDown={navigate}
      className="layer-editor-chrome editor-picker"
    >
      {children}
    </div>
  );
}
