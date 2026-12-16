// What the extension did with Etsy's ship-by dialog, floating beside it on the order page.
import { useEffect, useState } from "react";
import { fillShipBy, watchShipBy } from "../etsy/ship-by";
import type { Timing } from "../etsy/page";
import { ask } from "../messages";
import { Icon } from "../shared";

type State =
  | { at: "filling" }
  | { at: "filled"; warning: string | null }
  | { at: "recorded"; to: number }
  | { at: "failed"; error: string };

const day = (to: number) =>
  new Date(to * 1000).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

interface Props {
  receipt: number;
  /** The new date in epoch seconds, as Etsy's dialog writes it. */
  to: number;
  stillHere?: () => boolean;
  /** The dialog is filled, so a page reload shouldn't fill it again. */
  onFilled?: () => void;
  timing?: Timing;
}

export function ShipByNotice({ receipt, to, stillHere, onFilled, timing }: Props) {
  const [state, setState] = useState<State>({ at: "filling" });
  const [open, setOpen] = useState(true);

  useEffect(() => {
    let live = true;
    let stop = () => {};
    const here = () => live && (stillHere?.() ?? true);
    const show = (next: State) => live && setState(next);

    async function moved(date: number) {
      const reply = await ask({ type: "shipByMoved", receipt, to: date });
      if (reply.ok) return show({ at: "recorded", to: date });
      show({
        at: "failed",
        error: `Etsy has the new date, but the app didn't save it: ${reply.error} In the app, press I changed it on Etsy.`,
      });
    }

    async function run() {
      const answer = await ask({ type: "shipByNote", receipt, to });
      const note = answer.ok ? answer.note : null;
      if (!here()) return;
      const filled = await fillShipBy(document, { receipt, to, note }, { ...timing, stillHere: here });
      if (!filled.ok) {
        return show({
          at: "failed",
          error: `${filled.error} Choose Update ship by date in the order's menu and pick ${day(to)} yourself.`,
        });
      }
      const warning = answer.ok ? null : `Your own message didn't load, so the note is Etsy's. ${answer.error}`;
      show({ at: "filled", warning });
      onFilled?.();
      stop = watchShipBy(document, filled.dialog, (date) => void moved(date), timing);
    }

    void run();
    return () => {
      live = false;
      stop();
    };
    // One run per mount: the hand-off names one order and one date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!open) return null;
  const tone = { filling: "info", filled: "info", recorded: "ok", failed: "off" }[state.at];
  return (
    <div className="sa-root sa-floating" role="status">
      <div className={`sa-strip sa-strip--${tone}`}>
        {state.at === "filling" ? (
          <span className="sa-spin" aria-hidden="true" />
        ) : (
          <Icon name={state.at === "failed" ? "alert" : "check"} />
        )}
        <span>{said(state, to)}</span>
        <button type="button" className="sa-iconbtn" aria-label="Close" onClick={() => setOpen(false)}>
          <Icon name="close" />
        </button>
      </div>
    </div>
  );
}

function said(state: State, to: number): string {
  if (state.at === "filling") return `Opening Etsy's dialog to move the ship-by date to ${day(to)}…`;
  if (state.at === "recorded") return `Ship-by date moved to ${day(state.to)}. The app has it too.`;
  if (state.at === "failed") return state.error;
  const ready = `Filled in ${day(to)}. Check the date and the note, then press Update and message buyer.`;
  return state.warning ? `${ready} ${state.warning}` : ready;
}
