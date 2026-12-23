import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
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
import { useIsPhone } from "../../phone/usePhone";
import { EtsyHandOffButton } from "./EtsyHandOffButton";
import { useEtsyHandOff } from "./etsyHandOff";
import { nextUrl, retryOrder } from "./nextPress";
import { PrintifyApprovalLink } from "./PrintifyApprovalLink";
import { ReviewButton } from "./ReviewButton";
import { type OpenTool, type RunOnReceipt, useReceiptAction } from "./useOrderPage";
import { Steady } from "./Steady";
import { DONE, NEXT, NEXT_ACTIONS, NEXT_BODY, NEXT_TITLE } from "./ui";
import { ErrorText } from "../../components/ui/ErrorText";

type Does = NextAction["does"];

const ICON: Record<Does, ReactNode> = {
  etsy: <PaperPlaneTiltIcon aria-hidden="true" />,
  printify: <ArrowSquareOutIcon aria-hidden="true" />,
  track: <TruckIcon aria-hidden="true" />,
  wait: <HourglassIcon aria-hidden="true" />,
  retry: <ArrowsClockwiseIcon aria-hidden="true" />,
};

/** The status moves on only when Printify reports the approval; an Etsy send says its own
 * (`etsyHandOff`). */
const OPENED: Partial<Record<Does, string>> = {
  printify:
    "Opened Printify in a new tab. The status moves to In production when Printify reports it approved.",
  track: "Opened the tracking in a new tab.",
};

function PrimaryAction({
  action,
  receipt,
  onPress,
}: {
  action: NextAction;
  receipt: number;
  onPress: (action: NextAction) => void;
}) {
  const phone = useIsPhone();
  if (phone && action.does === "printify")
    return <PrintifyApprovalLink url={action.url} label={action.label} receipt={receipt} />;

  return (
    <button
      type="button"
      className={action.does === "wait" ? "btn btn-secondary" : "btn btn-primary"}
      disabled={action.does === "wait"}
      onClick={() => onPress(action)}
    >
      {ICON[action.does]}
      {action.label}
    </button>
  );
}

/** The one thing to do now. The main button acts directly; a tool button opens its tool
 * through `onTool`, and is disabled without one. */
export function NextCard({ page, onTool }: { page: CustomOrderPage; onTool?: OpenTool }) {
  const { order } = page.custom;
  const { title, body, primary, secondary, make_anyway: makeAnyway } = page.next_step;
  // Kept with the card it was opened from: a live update to another card drops the note.
  const [opened, setOpened] = useState<{ does: Does; on: string } | null>(null);

  const { run, busy, refusal } = useReceiptAction(order.receipt);
  const message = page.next_step.message;
  const review = message?.review;
  const etsy = message?.does === "hand_off";
  const sending = useEtsyHandOff(
    {
      part: "custom",
      receipt: page.receipt,
      message: primary?.message,
      label: primary?.label ?? "",
      labels: Object.values(page.custom.presentation.send_labels),
    },
    { conversation: page.conversation_id, step: title },
  );

  function press(action: NextAction) {
    if (action.does === "retry") return void run(() => retryOrder(order.receipt));
    const url = nextUrl(action, order.receipt, order.parcels);
    if (url) window.open(url, "_blank", "noopener");
    setOpened({ does: action.does, on: title });
  }

  const note = opened?.on === title && OPENED[opened.does];
  return (
    <section className={`ox-next ${NEXT}`} aria-label="Next step">
      <div>
        <span className="eyebrow text-accent-700">Next</span>
        <h2 className={NEXT_TITLE}>{title}</h2>
        <p className={NEXT_BODY}>{body}</p>
      </div>
      {review && (
        <>
          <ReviewButton
            label={review}
            others={Object.values(page.custom.presentation.review_labels)}
            error={message?.error}
          />
          {(secondary.length > 0 || makeAnyway) && (
            <div className="quiet-ways">
              <OtherWays page={page} onTool={onTool} quiet />
            </div>
          )}
        </>
      )}
      {!review && (primary || secondary.length > 0 || makeAnyway) && (
        <div className={NEXT_ACTIONS}>
          {primary && etsy && (
            <EtsyHandOffButton sending={sending} className="btn btn-primary" disabled={busy} />
          )}
          {primary && !etsy && (
            <PrimaryAction action={primary} receipt={order.receipt} onPress={press} />
          )}
          <OtherWays page={page} onTool={onTool} />
        </div>
      )}
      {etsy && sending.told && !sending.pressed && (
        <p className="m-0 text-sm text-ink-muted">{sending.told}</p>
      )}
      {etsy && sending.pressed && (
        <p className={DONE}>
          <CheckIcon weight="bold" aria-hidden="true" />{" "}
          <Steady text={sending.told ?? ""} others={sending.others.map(({ told }) => told)} />
        </p>
      )}
      {note && (
        <p className={DONE}>
          <CheckIcon weight="bold" aria-hidden="true" /> {note}
        </p>
      )}
      <AgentSession page={page} />
      <ResumedRuns page={page} run={run} busy={busy} />
      {page.next_step.print_file && (
        <PrintFileFixes
          page={page}
          run={run}
          busy={busy}
          problems={page.next_step.print_file.problems}
        />
      )}
      {refusal && <ErrorText>{refusal}</ErrorText>}
    </section>
  );
}

/** Make it anyway, and the tools (Refine design, Adjust mockup); `quiet` beside a message to
 * send. */
function OtherWays({
  page,
  onTool,
  quiet = false,
}: {
  page: CustomOrderPage;
  onTool: OpenTool | undefined;
  quiet?: boolean;
}) {
  const { secondary, make_anyway: makeAnyway } = page.next_step;
  const { run, busy } = useReceiptAction(page.receipt);
  return (
    <>
      {makeAnyway && (
        <button
          type="button"
          className={quiet ? "btn btn-ghost btn-sm" : "btn btn-secondary"}
          disabled={busy}
          onClick={() =>
            void run(() =>
              client.POST("/api/orders/{receipt}/extra-revision", orderPath(page.receipt)),
            )
          }
        >
          Make it anyway
        </button>
      )}
      {secondary.length > 0 && (
        // Together, so they share a line under a button that leaves them too little room.
        <div className="-ml-1 flex flex-wrap gap-x-[10px] gap-y-1">
          {secondary.map((tool) => (
            <button
              key={tool.label}
              type="button"
              className={quiet ? "btn btn-ghost btn-sm" : "btn btn-ghost"}
              disabled={!onTool}
              onClick={() => onTool?.(tool.tool)}
            >
              {tool.label}
            </button>
          ))}
        </div>
      )}
    </>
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
function ResumedRuns({
  page,
  run: runOnReceipt,
  busy,
}: {
  page: CustomOrderPage;
  run: RunOnReceipt;
  busy: boolean;
}) {
  const resumed = page.custom.runs.filter((run) => run.state === "asking" && run.resumed_at);
  const finish = (run: string) =>
    void runOnReceipt(() =>
      client.POST("/api/orders/{receipt}/runs/{run}/finish", {
        params: { path: { receipt: page.receipt, run } },
      }),
    );
  return resumed.map((run) => (
    <div key={run.id} className={NEXT_ACTIONS}>
      <p className={NEXT_BODY}>
        The design agent asked a question in its T3 thread and carried on after your answer. Finish
        the run to use what it saved.
      </p>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={busy}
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
  run,
  busy,
  problems,
}: {
  page: CustomOrderPage;
  run: RunOnReceipt;
  busy: boolean;
  problems: string[];
}) {
  const receipt = page.receipt;
  const picker = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState(false);
  const supply = (file: File | undefined) => {
    if (file) void run(() => supplyPrintFile(receipt, file));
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
          void run(() => client.POST("/api/orders/{receipt}/print-file-run", orderPath(receipt)))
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
            void run(() => client.POST("/api/orders/{receipt}/print-anyway", orderPath(receipt)));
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
