import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { useModal } from "../../../hooks/useModal";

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

export function Picker({
  label,
  style,
  onClose,
  children,
}: {
  label: string;
  style: CSSProperties;
  onClose: () => void;
  children: ReactNode;
}) {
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
      className="z-50 flex flex-col overflow-y-auto rounded-md border border-divider bg-surface p-3 [box-shadow:var(--shadow-lg)]"
    >
      {children}
    </div>
  );
}
