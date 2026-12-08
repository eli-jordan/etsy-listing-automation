import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePush } from "../push/usePush";
import "./turnOnCard.css";

const DISMISSED = "push-card-dismissed";

function wasDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED) === "1";
  } catch {
    return false;
  }
}

/** A storage failure just shows the card again next time. */
function rememberDismissed(): void {
  try {
    localStorage.setItem(DISMISSED, "1");
  } catch {
    // Admin still has the switch.
  }
}

/** The Dashboard's one-time card: only in the Home Screen app, with push, while this device
 * has no subscription the server knows, until Not now (interactions, *The one-time card*). */
export function TurnOnCard() {
  const push = usePush({ devices: false });
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState(wasDismissed);
  if (dismissed || push.state !== "off") return null;
  const turnOn = async () => {
    if (await push.turnOn()) navigate("/admin?section=notifications");
  };
  return (
    <section className="pn-card" aria-label="Notifications">
      <img className="pn-card__icon" src="/apple-touch-icon.png" alt="" />
      <h2 className="pn-card__title">Know when an order needs you</h2>
      {push.error && (
        <p className="pn-card__error adm-warn" role="alert">
          {push.error}
        </p>
      )}
      <div className="pn-card__actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={push.busy}
          onClick={() => void turnOn()}
        >
          Turn on notifications
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => {
            rememberDismissed();
            setDismissed(true);
          }}
        >
          Not now
        </button>
      </div>
    </section>
  );
}
