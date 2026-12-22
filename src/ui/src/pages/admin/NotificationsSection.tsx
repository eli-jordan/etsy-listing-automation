import { BellRingingIcon } from "@phosphor-icons/react/dist/csr/BellRinging";
import { BellSlashIcon } from "@phosphor-icons/react/dist/csr/BellSlash";
import { type ReactNode, useEffect, useState } from "react";
import type { PushDevice } from "../../api/push";
import type { WorkspaceSettings } from "../../api/workspaceSettings";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { deviceName, isAppleMobile } from "../../push/support";
import { type SampleKind, usePush } from "../../push/usePush";
import { useAppConfig } from "../../api/appConfig";
import { Panel } from "./Panel";
import { errorMessage } from "../../errors";
import { Spinner } from "../../components/ui/Spinner";
import { Alert } from "../../components/ui/Alert";
import { Switch } from "../../components/ui/Switch";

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
    <Panel
      id="pn-title"
      title="Notifications"
      lede="A notification when an order or follow-up needs you, and the count on the Listings icon. Each device turns them on for itself."
    >
      <ThisDevice push={push} />
      <Kinds settings={settings} locked={locked} onSave={onSave} />
      <Devices push={push} />
    </Panel>
  );
}

const NOTE = "m-0 text-base leading-[1.5]";

function Warn({ children, className = "" }: { children: string; className?: string }) {
  return (
    <Alert tone="warn" className={className}>
      <span>{children}</span>
    </Alert>
  );
}

function Actions({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-wrap gap-2 ${className}`}>{children}</div>;
}

/** This device's state: a bell, green when on. */
function State({ on, children }: { on: boolean; children: string }) {
  const Icon = on ? BellRingingIcon : BellSlashIcon;
  return (
    <p className="mb-3 flex items-center gap-2 text-base font-semibold">
      <Icon
        size={20}
        weight="bold"
        className={`flex-none ${on ? "text-accent-2-700" : "text-neutral-600"}`}
        aria-hidden="true"
      />
      {children}
    </p>
  );
}

function Group({ children }: { children: string }) {
  return <h3 className="eyebrow mt-6 mb-2">{children}</h3>;
}

/** A setting or a device: its label and hint, then its control. */
function Row({
  label,
  hint,
  children,
  testId,
}: {
  label: string;
  hint: string;
  children?: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="flex items-center justify-between gap-3 border-t border-t-divider py-3"
      data-testid={testId}
    >
      <span className="flex min-w-0 flex-col gap-[2px]">
        <span className="text-base font-semibold">{label}</span>
        <span className="hint">{hint}</span>
      </span>
      {children}
    </div>
  );
}

function Busy({ busy, label }: { busy: boolean; label: string }) {
  return busy ? (
    <>
      <Spinner /> {label}
    </>
  ) : (
    label
  );
}

/** "this iPhone", "this Mac", or "this device" when the browser doesn't say. */
function thisDevice(): string {
  return `this ${deviceName()}`;
}

function ThisDevice({ push }: { push: Push }) {
  switch (push.state) {
    case "loading":
      return null;
    case "unsupported":
      return (
        <p className={NOTE}>
          Notifications go to the installed Listings app. Install it from your browser (the install
          icon in Chrome's address bar), or add it to an iPhone's Home Screen, then turn them on
          from there.
        </p>
      );
    case "browser":
      return (
        <p className={NOTE}>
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
      <State on={false}>{`Off on ${thisDevice()}`}</State>
      {push.error && <Warn className="mb-3">{push.error}</Warn>}
      <Actions>
        <button
          type="button"
          className="btn btn-primary"
          disabled={push.busy}
          onClick={() => void push.turnOn()}
        >
          <Busy busy={push.busy} label="Turn on notifications" />
        </button>
      </Actions>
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
      setRefused(`The test didn't go: ${errorMessage(failure, "")}`);
    }
  };
  return (
    <>
      <State on>{`On for ${thisDevice()}`}</State>
      <MacHint />
      {refused && <Warn className="mb-3">{refused}</Warn>}
      {push.error && <Warn className={refused ? "" : "mb-3"}>{push.error}</Warn>}
      <Actions>
        <button type="button" className="btn btn-secondary" onClick={() => void test()}>
          {sent ? "Sent" : "Send a test"}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={push.busy}
          onClick={() => void push.turnOff()}
        >
          {`Turn off on ${thisDevice()}`}
        </button>
      </Actions>
      <Samples push={push} />
    </>
  );
}

const SAMPLES: [SampleKind, string][] = [
  ["printify_approval", "✅ Printify approval"],
  ["on_hold_in_printify", "✅ On hold in Printify"],
  ["shipped", "📩 Shipped note"],
  ["delivered", "📩 Check-in"],
  ["review-request", "📩 Review request"],
  ["question", "💬 Question"],
  ["awaiting_seller", "👉 Waiting on you"],
  ["needs_photo", "📸 New photo"],
  ["awaiting_review", "🎨 Designs to review"],
  ["proof_ready", "🎨 Proof ready"],
  ["extra_revision_requested", "✏️ Extra revision"],
  ["reply_to_read", "👀 Buyer's reply"],
  ["asking", "🔍 Message to check"],
  ["send_failed", "❗ Message not sent"],
  ["ship_by_risk", "⏰ Ship-by at risk"],
  ["blocked", "⛔ Blocked"],
  ["summary", "📋 Several orders"],
  ["rollup", "☀️ Morning roll-up"],
  ["alert", "⚠️ Shop alert"],
  ["test", "🔔 Test"],
];

/** A buyer simulator's sample notifications, folded away under the test: one made-up push of
 * each kind, to see how it looks on this device. */
function Samples({ push }: { push: Push }) {
  const simulator = useAppConfig().simulator;
  const [sent, setSent] = useState<SampleKind | null>(null);
  const [refused, setRefused] = useState("");
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(null), SENT_MS);
    return () => window.clearTimeout(timer);
  }, [sent]);
  if (!simulator) return null;
  const send = async (kind: SampleKind) => {
    setRefused("");
    try {
      const delivery = await push.sample(kind);
      if (delivery?.ok) setSent(kind);
      else if (delivery) setRefused(`The sample didn't go: ${delivery.reason}`);
    } catch (failure) {
      setRefused(`The sample didn't go: ${errorMessage(failure, "")}`);
    }
  };
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-base font-semibold">Sample notifications</summary>
      <p className="hint mt-2 mb-2">
        The simulator only: one made-up notification of each kind, to this device.
      </p>
      {refused && <Warn className="mb-2">{refused}</Warn>}
      <Actions>
        {SAMPLES.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void send(kind)}
          >
            {sent === kind ? "Sent" : label}
          </button>
        ))}
      </Actions>
    </details>
  );
}

/** On a Mac the browser's permission isn't the last word: macOS has its own switch, off by
 * default for a browser that has never notified. */
function MacHint() {
  if (deviceName() !== "Mac") return null;
  const app = /Chrome/.test(navigator.userAgent) ? "Google Chrome" : "Listings";
  return (
    <p className="hint mb-3">
      {`Nothing showing up? Turn on ${app} in System Settings → Notifications, and check Focus is off.`}
    </p>
  );
}

function Blocked({ push }: { push: Push }) {
  const apple = isAppleMobile();
  return (
    <>
      <Warn>
        {apple
          ? `Notifications are blocked for Listings on ${thisDevice()}, and only Settings can allow them now.`
          : "Notifications are blocked for Listings in this browser, and only its settings can allow them now."}
      </Warn>
      <ol className="my-3 pl-[1.3em] text-md leading-[1.6]">
        {apple ? (
          <>
            <li>Open the Settings app</li>
            <li>Tap Notifications, then Listings</li>
            <li>Turn on Allow Notifications and Badges</li>
          </>
        ) : (
          <>
            <li>
              Open the browser's notification settings (in Chrome: Settings → Privacy and security →
              Site settings → Notifications)
            </li>
            <li>Under Not allowed, find this site and change it to Allow</li>
            <li>Come back here and click Check again</li>
          </>
        )}
      </ol>
      <Actions className="mb-3">
        <button
          type="button"
          className="btn btn-primary"
          disabled={push.busy}
          onClick={() => void push.checkAgain()}
        >
          <Busy busy={push.busy} label="Check again" />
        </button>
      </Actions>
    </>
  );
}

type Kind = "orders" | "follow_ups" | "alerts" | "pinterest" | "rollup";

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
  [
    "pinterest",
    "Pinterest pins",
    "Next week's pins ready, Sunday's reminder of pins still to review, a pin that didn't post, and a Pinterest task the agent couldn't finish.",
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
      <Group>Notify me about</Group>
      {KINDS.map(([kind, label, hint]) => (
        <Row key={kind} label={label} hint={hint}>
          <Switch
            checked={values[kind]}
            onChange={() => flip(kind)}
            label={label}
            disabled={locked}
          />
        </Row>
      ))}
      <Row label="Roll-up time" hint="Every day">
        <input
          className="input w-auto min-w-[96px] flex-none text-center"
          type="time"
          step={900}
          value={time}
          aria-label="Roll-up time"
          disabled={locked || !values.rollup}
          onChange={(event) => setTime(event.target.value)}
          onBlur={leaveTime}
        />
      </Row>
      <p className="hint">
        The badge counts every order that needs you, even kinds switched off here. Use Focus on each
        device for quiet hours.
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
      setFailed(errorMessage(failure, "Could not remove the device"));
    }
  };
  const removingName = push.devices.find((d) => d.id === removing)?.name ?? "device";
  return (
    <>
      <Group>Devices</Group>
      {failed && <Warn>{failed}</Warn>}
      {newest.length === 0 && <p className="hint">No device has notifications on yet.</p>}
      {newest.map((device) => (
        <Row
          key={device.id}
          label={device.id === push.thisDevice ? `This ${deviceName()}` : device.name}
          hint={deviceLine(device)}
          testId="push-device"
        >
          {device.id !== push.thisDevice && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setRemoving(device.id)}
            >
              Remove
            </button>
          )}
        </Row>
      ))}
      {removing && (
        <ConfirmDialog
          title={`Stop notifications on this ${removingName}?`}
          confirmLabel="Remove"
          danger
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        >
          <p>It can turn them on again from its Listings app.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
