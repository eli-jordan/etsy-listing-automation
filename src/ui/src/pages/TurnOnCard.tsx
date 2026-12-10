import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePush } from "../push/usePush";
import { Alert } from "../components/ui/Alert";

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
    <section
      className="mb-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 rounded-md border border-l-4 border-divider border-l-accent bg-neutral-100 px-4 pt-3 pb-4"
      aria-label="Notifications"
    >
      <img className="size-10 rounded-[10px]" src="/apple-touch-icon.png" alt="" />
      <h2 className="m-0 self-center text-lg leading-[1.3]">Know when an order needs you</h2>
      {push.error && (
        <Alert tone="warn" className="col-span-full">
          {push.error}
        </Alert>
      )}
      <div className="col-span-full flex gap-2">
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
