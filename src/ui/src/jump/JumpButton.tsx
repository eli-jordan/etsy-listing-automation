import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { deviceName } from "../push/support";
import { whenPageReady } from "../telemetry/pageView";
import { startWait, type Wait } from "../telemetry/waits";
import type { JumpBox } from "./JumpBox";
import { remember, thingAt } from "./recents";
import { KEY } from "./ui";

const MODAL = '[aria-modal="true"]:not([aria-hidden="true"])';

// A page that draws every frame may never be idle. Safari has no idle callback.
const whenIdle = (run: () => void) =>
  "requestIdleCallback" in window ? requestIdleCallback(run, { timeout: 1000 }) : setTimeout(run);

/** The sidebar's search button, its shortcut, and the box they open. The box's code is loaded once
 * the first page is ready, or on the first press if that comes sooner. */
export function JumpButton() {
  const { pathname } = useLocation();
  const [Box, setBox] = useState<typeof JumpBox | null>(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const wait = useRef<Wait | null>(null);
  const apple = ["Mac", "iPad"].includes(deviceName());

  useEffect(() => {
    const thing = thingAt(pathname);
    if (thing) remember(thing);
  }, [pathname]);

  const load = useCallback(
    () => import("./JumpBox").then((module) => setBox(() => module.JumpBox)),
    [],
  );
  useEffect(() => whenPageReady(() => whenIdle(() => void load().catch(() => undefined))), [load]);

  const hide = useCallback(() => {
    wait.current?.unfinished();
    setOpen(false);
  }, []);
  const show = () => {
    wait.current = startWait("open jump");
    setTyped("");
    setOpen(true);
    load().catch(hide);
  };
  const onShown = useCallback(() => wait.current?.done(), []);

  /** While the box's code is on its way, what is typed is for the box, not for the page. */
  const keepForBox = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") hide();
    if (event.key.length === 1) setTyped((before) => before + event.key);
  };
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (open && !Box) keepForBox(event);
    const held = apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (!held || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
    event.preventDefault();
    if (event.repeat) return;
    if (open) hide();
    else if (!document.querySelector(MODAL)) show();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, []);

  return (
    <>
      <button
        type="button"
        className="mb-3 w-full flex-none justify-start gap-2 rounded-md px-[10px] py-[8px] font-medium whitespace-nowrap text-ink-muted [background:var(--color-neutral-100)] [border:1px_solid_var(--color-divider)] hover:border-ink-45"
        aria-haspopup="dialog"
        aria-keyshortcuts={apple ? "Meta+K" : "Control+K"}
        onClick={show}
      >
        <MagnifyingGlassIcon weight="bold" className="flex-none text-base" aria-hidden="true" />
        Search or jump to
        <kbd className={`ml-auto ${KEY}`} aria-hidden="true">
          {apple ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      {open &&
        Box &&
        createPortal(<Box typed={typed} onClose={hide} onShown={onShown} />, document.body)}
    </>
  );
}
