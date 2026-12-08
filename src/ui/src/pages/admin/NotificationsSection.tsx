import { BellRingingIcon } from "@phosphor-icons/react/dist/csr/BellRinging";
import { BellSlashIcon } from "@phosphor-icons/react/dist/csr/BellSlash";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useState } from "react";
import type { PushDevice } from "../../api/push";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { usePush } from "../../push/usePush";
import "./notifications.css";

export type NotificationsSettings = WorkspaceSettings["notifications"];
type Push = ReturnType<typeof usePush>;

const SENT_MS = 3000;

/** Admin → Notifications (interactions, *Admin → Notifications*): this device's state, then
 * what pushes, the roll-up time and the devices. The switches save like other settings. */
export function NotificationsSection({
  settings,
  locked,
  onSave,
}: {
  settings: NotificationsSettings;
  locked: boolean;
  onSave: (changes: Partial<NotificationsSettings>) => void;
}) {
  const push = usePush();
  return (
    <section className="b-panel" aria-labelledby="pn-title">
      <div className="b-panel__head">
        <div>
          <h2 className="b-panel__title" id="pn-title">
            Notifications
          </h2>
          <p className="b-panel__lede">
            A notification when an order or follow-up needs you, and the count on the Listings icon.
            Each iPhone turns them on for itself.
          </p>
        </div>
      </div>
      <ThisDevice push={push} />
      <Kinds settings={settings} locked={locked} onSave={onSave} />
      <Devices push={push} />
    </section>
  );
}

function Warn({ children }: { children: string }) {
  return (
    <div className="adm-warn" role="alert">
      <WarningIcon size={16} weight="fill" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

function Busy({ busy, label }: { busy: boolean; label: string }) {
  return busy ? (
    <>
      <CircleNotchIcon size={14} className="adm-spin" aria-hidden="true" /> {label}
    </>
  ) : (
    label
  );
}

function ThisDevice({ push }: { push: Push }) {
  switch (push.state) {
    case "loading":
      return null;
    case "unsupported":
      return (
        <p className="pn-note">
          Notifications go to iPhones. Turn them on from the Listings app on your iPhone's Home
          Screen.
        </p>
      );
    case "browser":
      return (
        <p className="pn-note">
          Add Listings to your Home Screen to get notifications: Share → Add to Home Screen, then
          open it from there.
        </p>
      );
    case "denied":
      return <Blocked push={push} />;
    case "off":
      return <Off push={push} />;
    case "on":
      return <On push={push} />;
  }
}

function Off({ push }: { push: Push }) {
  return (
    <>
      <p className="pn-state pn-state--off">
        <BellSlashIcon size={20} weight="bold" aria-hidden="true" />
        Off on this iPhone
      </p>
      {push.error && <Warn>{push.error}</Warn>}
      <div className="pn-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={push.busy}
          onClick={() => void push.turnOn()}
        >
          <Busy busy={push.busy} label="Turn on notifications" />
        </button>
      </div>
    </>
  );
}

function On({ push }: { push: Push }) {
  const [sent, setSent] = useState(false);
  const [refused, setRefused] = useState("");
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(false), SENT_MS);
    return () => window.clearTimeout(timer);
  }, [sent]);
  const test = async () => {
    setRefused("");
    try {
      const delivery = await push.test();
      if (delivery?.ok) setSent(true);
      else if (delivery) setRefused(`The test didn't go: ${delivery.reason}`);
    } catch (failure) {
      setRefused(`The test didn't go: ${failure instanceof Error ? failure.message : ""}`);
    }
  };
  return (
    <>
      <p className="pn-state">
        <BellRingingIcon size={20} weight="bold" aria-hidden="true" />
        On for this iPhone
      </p>
      {refused && <Warn>{refused}</Warn>}
      {push.error && <Warn>{push.error}</Warn>}
      <div className="pn-actions">
        <button type="button" className="btn btn-secondary" onClick={() => void test()}>
          {sent ? "Sent" : "Send a test"}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={push.busy}
          onClick={() => void push.turnOff()}
        >
          Turn off on this iPhone
        </button>
      </div>
    </>
  );
}

function Blocked({ push }: { push: Push }) {
  return (
    <>
      <Warn>
        Notifications are blocked for Listings on this iPhone, and only Settings can allow them now.
      </Warn>
      <ol className="pn-steps">
        <li>Open the Settings app</li>
        <li>Tap Notifications, then Listings</li>
        <li>Turn on Allow Notifications and Badges</li>
      </ol>
      <div className="pn-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={push.busy}
          onClick={() => void push.checkAgain()}
        >
          <Busy busy={push.busy} label="Check again" />
        </button>
      </div>
    </>
  );
}

type Kind = "orders" | "follow_ups" | "alerts" | "rollup";

const KINDS: [Kind, string, string][] = [
  [
    "orders",
    "Orders that need you",
    "A question, a photo to check, a proof to send, a Printify problem. One notification when several arrive at once.",
  ],
  [
    "follow_ups",
    "Follow-ups due",
    "A shipped note, delivered check-in or review request ready to send.",
  ],
  [
    "alerts",
    "Shop alerts",
    "Etsy sync failing, buyer messages not reaching the app, Etsy sign-in ending, backups failing. Once each, then in the roll-up until fixed.",
  ],
  ["rollup", "Morning roll-up", "What's still waiting, once a day. Skipped when nothing is."],
];

function Kinds({
  settings,
  locked,
  onSave,
}: {
  settings: NotificationsSettings;
  locked: boolean;
  onSave: (changes: Partial<NotificationsSettings>) => void;
}) {
  const [values, setValues] = useState(settings);
  const [time, setTime] = useState(settings.rollup_time);
  const flip = (kind: Kind) => {
    const next = !values[kind];
    setValues({ ...values, [kind]: next });
    onSave({ [kind]: next });
  };
  const leaveTime = () => {
    if (!time || time === values.rollup_time) return;
    setValues({ ...values, rollup_time: time });
    onSave({ rollup_time: time });
  };
  return (
    <>
      <h3 className="pn-group">Notify me about</h3>
      {KINDS.map(([kind, label, hint]) => (
        <div key={kind} className="pn-toggle">
          <span className="pn-toggle__text">
            <span className="pn-toggle__label">{label}</span>
            <span className="pn-toggle__hint">{hint}</span>
          </span>
          <span className="box-toggle">
            <button
              type="button"
              className="box-toggle__switch"
              role="switch"
              aria-checked={values[kind]}
              aria-label={label}
              disabled={locked}
              onClick={() => flip(kind)}
            >
              <i />
            </button>
          </span>
        </div>
      ))}
      <div className="pn-row">
        <span className="pn-row__text">
          <span className="pn-row__label">Roll-up time</span>
          <span className="pn-row__hint">Every day</span>
        </span>
        <input
          className="input pn-time"
          type="time"
          step={900}
          value={time}
          aria-label="Roll-up time"
          disabled={locked || !values.rollup}
          onChange={(event) => setTime(event.target.value)}
          onBlur={leaveTime}
        />
      </div>
      <p className="pn-row__hint">
        The badge counts every order that needs you, even kinds switched off here. Use Focus on the
        iPhone for quiet hours.
      </p>
    </>
  );
}

function when(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (date.toDateString() === now.toDateString()) return "today";
  const year = date.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return date.toLocaleDateString("en-US", { month: "long", day: "numeric", year });
}

function deviceLine(device: PushDevice): string {
  const reached = device.last_reached_at ? ` · last reached ${when(device.last_reached_at)}` : "";
  return `Turned on ${when(device.created_at)}${reached}`;
}

function Devices({ push }: { push: Push }) {
  const [removing, setRemoving] = useState<string | null>(null);
  const [failed, setFailed] = useState("");
  if (push.devices === null) return null;
  const newest = [...push.devices].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const remove = async (id: string) => {
    setRemoving(null);
    setFailed("");
    try {
      await push.remove(id);
    } catch (failure) {
      setFailed(failure instanceof Error ? failure.message : "Could not remove the device");
    }
  };
  return (
    <>
      <h3 className="pn-group">Devices</h3>
      {failed && <Warn>{failed}</Warn>}
      {newest.length === 0 && <p className="pn-row__hint">No iPhone has notifications on yet.</p>}
      {newest.map((device) => (
        <div key={device.id} className="pn-row" data-testid="push-device">
          <span className="pn-row__text">
            <span className="pn-row__label">
              {device.id === push.thisDevice ? "This iPhone" : device.name}
            </span>
            <span className="pn-row__hint">{deviceLine(device)}</span>
          </span>
          {device.id !== push.thisDevice && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setRemoving(device.id)}
            >
              Remove
            </button>
          )}
        </div>
      ))}
      {removing && (
        <ConfirmDialog
          title="Stop notifications on this iPhone?"
          confirmLabel="Remove"
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        >
          <p>It can turn them on again from its Home Screen app.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
