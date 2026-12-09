import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { HourglassIcon } from "@phosphor-icons/react/dist/csr/Hourglass";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { useRef, useState, type ReactNode } from "react";
import { client } from "../../api/client";
import {
  orderPath,
  supplyPrintFile,
  type NextAction,
  type CustomOrderPage,
} from "../../api/orders";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { etsyOrderUrl, PRINTIFY_ORDERS_URL, trackingUrl } from "./links";
import { PrintifyApprovalLink } from "./PrintifyApprovalLink";
import type { OpenTool, OrderActions } from "./useOrderPage";
import { DONE, NEXT, NEXT_ACTIONS, NEXT_BODY, NEXT_EYEBROW, NEXT_TITLE, REFUSED } from "./ui";

type Does = NextAction["does"];

const ICON: Record<Does, ReactNode> = {
  etsy: <PaperPlaneTiltIcon aria-hidden="true" />,
  printify: <ArrowSquareOutIcon aria-hidden="true" />,
  track: <TruckIcon aria-hidden="true" />,
  wait: <HourglassIcon aria-hidden="true" />,
  retry: <ArrowsClockwiseIcon aria-hidden="true" />,
};

/** The status moves on only when the app sees the message sent or Printify reports the
 * approval; the app never sends on Etsy itself. */
const OPENED: Partial<Record<Does, string>> = {
  etsy: "Opened the order on Etsy in a new tab. Open the buyer's conversation from it to send the message; the status moves on when the app sees it sent.",
  printify:
    "Opened Printify in a new tab. The status moves to In production when Printify reports it approved.",
  track: "Opened the tracking in a new tab.",
};

function openIn(url: string) {
  window.open(url, "_blank", "noopener");
}

function PrimaryAction({
  action,
  receipt,
  phone,
  fromComputer,
  onPress,
}: {
  action: NextAction;
  receipt: number;
  phone: boolean;
  fromComputer: boolean;
  onPress: (action: NextAction) => void;
}) {
  if (phone && action.does === "printify")
    return <PrintifyApprovalLink url={action.url} label={action.label} receipt={receipt} phone />;

  return (
    <button
      type="button"
      className={action.does === "wait" ? "btn btn-secondary" : "btn btn-primary"}
      disabled={action.does === "wait"}
      onClick={() => onPress(action)}
    >
      {fromComputer ? <DesktopIcon aria-hidden="true" /> : ICON[action.does]}
      {fromComputer ? "Send from your computer" : action.label}
    </button>
  );
}

/** The one thing to do now. The main button acts directly; a tool button opens its tool
 * through `onTool`, and is disabled without one. On a `phone` an Etsy send waits for the
 * computer, where the Chrome extension fills in the message (interactions, *Phone*). */
export function NextCard({
  page,
  act,
  refusal,
  onTool,
  phone = false,
}: {
  page: CustomOrderPage;
  act: OrderActions;
  refusal: string;
  onTool?: OpenTool;
  phone?: boolean;
}) {
  const { order } = page.custom;
  const {
    title,
    body,
    primary,
    secondary,
    make_anyway: makeAnyway,
  } = page.custom.presentation.next;
  // Kept with the card it was opened from, like the hand-off note below.
  const [opened, setOpened] = useState<{ does: Does; on: string } | null>(null);
  // The card it was handed over on: a live update to another card drops the note.
  const [handedOverOn, setHandedOverOn] = useState<string | null>(null);
  const fromComputer = phone && primary?.does === "etsy";
  const handedOver = handedOverOn === title;

  const [retrying, setRetrying] = useState(false);
  function retry() {
    if (retrying) return;
    setRetrying(true);
    void act(() => client.POST("/api/orders/{receipt}/retry", orderPath(order.receipt))).finally(
      () => setRetrying(false),
    );
  }

  const [making, setMaking] = useState(false);
  function makeIt() {
    if (making) return;
    setMaking(true);
    void act(() =>
      client.POST("/api/orders/{receipt}/extra-revision", orderPath(order.receipt)),
    ).finally(() => setMaking(false));
  }

  function press({ does, message, url }: NextAction) {
    if (fromComputer) return setHandedOverOn(title);
    if (does === "retry") return retry();
    if (does === "etsy") openIn(etsyOrderUrl(order.receipt, message));
    if (does === "printify") openIn(url ?? PRINTIFY_ORDERS_URL);
    if (does === "track") openIn(trackingUrl(order.receipt, order.parcels));
    setOpened({ does, on: title });
  }

  const note = opened?.on === title && OPENED[opened.does];
  return (
    <section className={`ox-next ${NEXT}`} aria-label="Next step">
      <div>
        <span className={NEXT_EYEBROW}>Next</span>
        <h2 className={NEXT_TITLE}>{title}</h2>
        <p className={NEXT_BODY}>{body}</p>
      </div>
      {(primary || secondary.length > 0 || makeAnyway) && (
        <div className={NEXT_ACTIONS}>
          {primary && (
            <PrimaryAction
              action={primary}
              receipt={order.receipt}
              phone={phone}
              fromComputer={fromComputer}
              onPress={press}
            />
          )}
          {makeAnyway && (
            <button type="button" className="btn btn-secondary" disabled={making} onClick={makeIt}>
              Make it anyway
            </button>
          )}
          {secondary.map((tool) => (
            <button
              key={tool.label}
              type="button"
              className="btn btn-ghost"
              disabled={!onTool}
              onClick={() => onTool?.(tool.tool)}
            >
              {tool.label}
            </button>
          ))}
        </div>
      )}
      {fromComputer && !handedOver && (
        <p className="m-0 text-[12.5px] text-ink-65">
          Sending goes through the Etsy extension in Chrome, so it happens on your computer.
        </p>
      )}
      {fromComputer && handedOver && (
        <p className={DONE}>
          <CheckIcon weight="bold" aria-hidden="true" />{" "}
          {`Ready on your computer: open this order there and press ${primary.label}. The extension fills in the Etsy message.`}
        </p>
      )}
      {note && (
        <p className={DONE}>
          <CheckIcon weight="bold" aria-hidden="true" /> {note}
        </p>
      )}
      <AgentSession page={page} />
      <ResumedRuns page={page} act={act} />
      {page.custom.presentation.next.print_file && (
        <PrintFileFixes
          page={page}
          act={act}
          problems={page.custom.presentation.next.print_file.problems}
        />
      )}
      {refusal && (
        <p className={REFUSED} role="alert">
          {refusal}
        </p>
      )}
    </section>
  );
}

/** The order's one T3 thread, once its first agent job started it: every job goes into it,
 * and the seller asks the agent there for anything else. */
function AgentSession({ page }: { page: CustomOrderPage }) {
  const link = page.custom.thread?.link;
  if (!link) return null;
  return (
    <div className={NEXT_ACTIONS} aria-label="Design agent">
      <a
        className="btn btn-secondary"
        href={link}
        target="_blank"
        rel="noreferrer"
        title="Opens this order's T3 thread, where its design agent works"
      >
        <ArrowSquareOutIcon aria-hidden="true" />
        Open agent session
      </a>
    </div>
  );
}

/** A run that stopped to ask, then carried on in its T3 thread once the seller answered
 * there: its versions count only once the seller finishes it here. */
function ResumedRuns({ page, act }: { page: CustomOrderPage; act: OrderActions }) {
  const [finishing, setFinishing] = useState<string | null>(null);
  const resumed = page.custom.runs.filter((run) => run.state === "asking" && run.resumed_at);
  const finish = (run: string) => {
    if (finishing !== null) return;
    setFinishing(run);
    void act(() =>
      client.POST("/api/orders/{receipt}/runs/{run}/finish", {
        params: { path: { receipt: page.receipt, run } },
      }),
    ).finally(() => setFinishing(null));
  };
  return resumed.map((run) => (
    <div key={run.id} className={NEXT_ACTIONS}>
      <p className={NEXT_BODY}>
        The design agent asked a question in its T3 thread and carried on after your answer. Finish
        the run to use what it saved.
      </p>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={finishing !== null}
        onClick={() => finish(run.id)}
      >
        Finish the run
      </button>
    </div>
  ));
}

/** interactions, *Blocked*: an approved order whose print file failed. The approved design
 * the buyer saw never changes; only the file that prints does. */
function PrintFileFixes({
  page,
  act,
  problems,
}: {
  page: CustomOrderPage;
  act: OrderActions;
  problems: string[];
}) {
  const receipt = page.receipt;
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const run = (action: Parameters<OrderActions>[0]) => {
    if (busy) return;
    setBusy(true);
    void act(action).finally(() => setBusy(false));
  };
  const supply = (file: File | undefined) => {
    if (file) run(() => supplyPrintFile(receipt, file));
  };
  const fixing = page.custom.runs.some(
    (r) => r.job === "print-file" && ["queued", "running", "asking"].includes(r.state),
  );
  return (
    <div className={NEXT_ACTIONS} aria-label="Fix the print file">
      <input
        ref={picker}
        type="file"
        accept="image/png"
        hidden
        aria-label="Print file"
        onChange={(event) => {
          supply(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        className="btn btn-secondary"
        disabled={busy}
        onClick={() => picker.current?.click()}
      >
        Supply a print file
      </button>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={busy || fixing}
        onClick={() =>
          run(() => client.POST("/api/orders/{receipt}/print-file-run", orderPath(receipt)))
        }
        title="Sends a job into the order's T3 thread to make a print file that passes"
      >
        {fixing ? "Agent fixing the print file…" : "Fix with an agent"}
      </button>
      {problems.length > 0 && (
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          Print anyway
        </button>
      )}
      {confirming && (
        <ConfirmDialog
          title="Print the file anyway?"
          confirmLabel="Print anyway"
          details="The file goes to Printify as it is, with the checks it failed:"
          onConfirm={() => {
            setConfirming(false);
            run(() => client.POST("/api/orders/{receipt}/print-anyway", orderPath(receipt)));
          }}
          onCancel={() => setConfirming(false)}
        >
          <ul>
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </div>
  );
}
