import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { DesktopIcon } from "@phosphor-icons/react/dist/csr/Desktop";
import { HourglassIcon } from "@phosphor-icons/react/dist/csr/Hourglass";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/csr/PaperPlaneTilt";
import { TruckIcon } from "@phosphor-icons/react/dist/csr/Truck";
import { useRef, useState, type ReactNode } from "react";
import {
  finishDesignRun,
  makeExtraRevision,
  printAnyway,
  retryOrder,
  startPrintFileSession,
  supplyPrintFile,
  type NextAction,
  type OrderPage,
} from "../../api/orders";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { etsyOrderUrl, PRINTIFY_ORDERS_URL, trackingUrl } from "./links";
import type { OpenTool, OrderActions } from "./useOrderPage";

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
  page: OrderPage;
  act: OrderActions;
  refusal: string;
  onTool?: OpenTool;
  phone?: boolean;
}) {
  const { order } = page;
  const { title, body, primary, secondary, make_anyway: makeAnyway } = page.presentation.next;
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
    void act(() => retryOrder(order.receipt)).finally(() => setRetrying(false));
  }

  const [making, setMaking] = useState(false);
  function makeIt() {
    if (making) return;
    setMaking(true);
    void act(() => makeExtraRevision(order.receipt)).finally(() => setMaking(false));
  }

  function press({ does, message, url }: NextAction) {
    if (fromComputer) return setHandedOverOn(title);
    if (does === "retry") return retry();
    if (does === "etsy") openIn(etsyOrderUrl(order.receipt, message));
    if (does === "printify") openIn(url ?? PRINTIFY_ORDERS_URL);
    if (does === "track") openIn(trackingUrl(order.receipt, order.tracking));
    setOpened({ does, on: title });
  }

  const note = opened?.on === title && OPENED[opened.does];
  return (
    <section className="ox-next" aria-label="Next step">
      <div>
        <span className="ox-next__eyebrow">Next</span>
        <h2 className="ox-next__title">{title}</h2>
        <p className="ox-next__body">{body}</p>
      </div>
      {(primary || secondary.length > 0 || makeAnyway) && (
        <div className="ox-next__actions">
          {primary && (
            <button
              type="button"
              className={primary.does === "wait" ? "btn btn-secondary" : "btn btn-primary"}
              disabled={primary.does === "wait"}
              onClick={() => press(primary)}
            >
              {fromComputer ? <DesktopIcon aria-hidden="true" /> : ICON[primary.does]}
              {fromComputer ? "Send from your computer" : primary.label}
            </button>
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
        <p className="ox-next__phone-note">
          Sending goes through the Etsy extension in Chrome, so it happens on your computer.
        </p>
      )}
      {fromComputer && handedOver && (
        <p className="ox-done">
          <CheckIcon weight="bold" aria-hidden="true" />{" "}
          {`Ready on your computer: open this order there and press ${primary.label}. The extension fills in the Etsy message.`}
        </p>
      )}
      {note && (
        <p className="ox-done">
          <CheckIcon weight="bold" aria-hidden="true" /> {note}
        </p>
      )}
      <RunningSessions page={page} />
      <ResumedRuns page={page} act={act} />
      {page.presentation.next.print_file && (
        <PrintFileFixes
          page={page}
          act={act}
          problems={page.presentation.next.print_file.problems}
        />
      )}
      {refusal && (
        <p className="ox-refused" role="alert">
          {refusal}
        </p>
      )}
    </section>
  );
}

/** A design run still working whose T3 thread the app has found: the seller can open its
 * session before it ends. Its timeline entry, with the same link, comes once it ends. */
function RunningSessions({ page }: { page: OrderPage }) {
  const running = page.runs.filter((run) => run.state === "running" && run.link);
  if (running.length === 0) return null;
  return (
    <div className="ox-next__actions" aria-label="Running design agent">
      {running.map((run) => (
        <a
          key={run.id}
          className="btn btn-secondary"
          href={run.link ?? undefined}
          target="_blank"
          rel="noreferrer"
          title={`Opens design run ${run.id}'s T3 thread while it works`}
        >
          <ArrowSquareOutIcon aria-hidden="true" />
          {running.length > 1 ? `Open agent session (${run.job})` : "Open agent session"}
        </a>
      ))}
    </div>
  );
}

/** A run that stopped to ask, then carried on in its T3 thread once the seller answered
 * there: its versions count only once the seller finishes it here. */
function ResumedRuns({ page, act }: { page: OrderPage; act: OrderActions }) {
  const [finishing, setFinishing] = useState<string | null>(null);
  const resumed = page.runs.filter((run) => run.state === "asking" && run.resumed_at);
  const finish = (run: string) => {
    if (finishing !== null) return;
    setFinishing(run);
    void act(() => finishDesignRun(page.order.receipt, run)).finally(() => setFinishing(null));
  };
  return resumed.map((run) => (
    <div key={run.id} className="ox-next__actions">
      <p className="ox-next__body">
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
  page: OrderPage;
  act: OrderActions;
  problems: string[];
}) {
  const receipt = page.order.receipt;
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
  const session = page.runs
    .filter((r) => r.job === "print-file" && r.state === "interactive")
    .at(-1);
  return (
    <div className="ox-next__actions" aria-label="Fix the print file">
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
      {session?.link ? (
        <a className="btn btn-secondary" href={session.link} target="_blank" rel="noreferrer">
          Open agent session
        </a>
      ) : (
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy}
          onClick={() => run(() => startPrintFileSession(receipt))}
        >
          Fix with an agent
        </button>
      )}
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
            run(() => printAnyway(receipt));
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
