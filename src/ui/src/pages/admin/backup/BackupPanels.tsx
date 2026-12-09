import { BackupDialog } from "./BackupDialog";
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { ClockCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ClockCounterClockwise";
import { CloudArrowUpIcon } from "@phosphor-icons/react/dist/csr/CloudArrowUp";
import { FolderIcon } from "@phosphor-icons/react/dist/csr/Folder";
import { HardDrivesIcon } from "@phosphor-icons/react/dist/csr/HardDrives";
import { LockKeyIcon } from "@phosphor-icons/react/dist/csr/LockKey";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { XCircleIcon } from "@phosphor-icons/react/dist/csr/XCircle";
import type { ReactNode } from "react";
import type {
  BackupStatus,
  DestinationStatus,
  HistoryEntry,
  RetentionSettings,
} from "../../../api/backup";
import type { BackupsOn, Copy } from "../../../shell/backupAttention";
import {
  ago,
  bytes,
  duration,
  everyLabel,
  lastPart,
  type RowResult,
  rowResult,
  when,
} from "./backupText";
import { MONO, PANEL, PANEL_LEDE, PANEL_TITLE, Panel } from "../Panel";
import {
  DIALOG_BUTTON,
  DIALOG_FOOT,
  DIALOG_LEDE,
  DIALOG_TITLE,
  ERROR,
  FACTS,
  FACT_DETAIL,
  FACT_TERM,
  FOOT,
  FOOT_NOTE,
  RUNNING,
  SUB,
  WARN_TINT,
} from "./ui";

const PILL = {
  ok: "bg-accent-2-100 font-semibold text-accent-2-800",
  warn: `${WARN_TINT} font-semibold text-warning-ink`,
  bad: "bg-[color-mix(in_srgb,var(--color-danger)_14%,var(--color-bg))] font-semibold text-danger-700",
  quiet: "bg-neutral-100 font-medium text-neutral-700",
};

const ICON_WARN = `${WARN_TINT} text-warning-ink`;
const INTRO_ICON = "mt-[3px] text-accent";
const NODE =
  "grid min-w-0 [align-content:start] [justify-items:start] gap-[4px] rounded-md border border-divider bg-bg p-3";
const NODE_HEAD = "inline-flex items-center gap-[6px] text-md font-semibold";
// On a phone each step reads top to bottom, its arrow pointing down.
const ARROW =
  "grid content-center justify-items-center self-center gap-[4px] px-2 text-center text-neutral-700 phone:grid-cols-[auto_minmax(0,1fr)_auto] phone:[justify-items:start] phone:items-center phone:gap-2 phone:px-3 phone:py-1 phone:text-left";
const ARROW_STEP =
  "grid h-[22px] w-[22px] place-items-center rounded-[50%] bg-accent-100 text-sm font-bold text-accent-800";
const ARROW_TEXT = "grid gap-[2px] text-sm leading-[1.35] phone:grid-flow-row";
const ARROW_ICON = "text-accent phone:[transform:rotate(90deg)]";
const RESULT_TONE = { ok: "text-accent-2-700", warn: "text-warning-ink", bad: "text-danger-700" };
const CHANGED_ROW =
  "grid grid-cols-[max-content_max-content_minmax(0,1fr)] items-center gap-2 phone:grid-cols-[max-content_minmax(0,1fr)]";

export function Pill({
  tone,
  className = "",
  children,
}: {
  tone: keyof typeof PILL;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`bk-pill--${tone} inline-flex items-center rounded-pill px-[10px] py-[2px] text-sm whitespace-nowrap ${PILL[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function NotSetUp({ onStart }: { onStart: () => void }) {
  return (
    <Panel
      id="bk-off"
      title="Backups are off"
      lede="This workspace isn't backed up yet. Set up a backup and the app saves a copy of everything in it on a schedule, while it's open."
    >
      <ul className="m-0 mb-4 grid max-w-[72ch] list-none gap-3 p-0 text-md *:grid *:grid-cols-[16px_minmax(0,1fr)] *:[align-items:start] *:gap-x-2">
        <li>
          <ClockCounterClockwiseIcon size={16} className={INTRO_ICON} />
          <span>
            <strong>Every 12 hours, or as often as you choose.</strong> Each backup only stores what
            changed, so it usually takes under a minute. Deploys, Prepare and AI runs wait while it
            runs.
          </span>
        </li>
        <li>
          <LockKeyIcon size={16} className={INTRO_ICON} />
          <span>
            <strong>Encrypted with your password.</strong> Without it no backup can be opened, so
            keep a copy in your password manager.
          </span>
        </li>
        <li>
          <CloudArrowUpIcon size={16} className={INTRO_ICON} />
          <span>
            <strong>Stored here, copied to the cloud.</strong> Backups go to a backup storage folder
            on this computer, then their new files are copied to destinations such as iCloud Drive
            or a NAS.
          </span>
        </li>
      </ul>
      <div className={FOOT}>
        <span className={FOOT_NOTE}>
          Already have backups from another computer? Add the folder that holds them as a
          destination, and set-up connects them instead of starting new ones.
        </span>
        <button type="button" className="btn btn-primary" onClick={onStart}>
          Set up backups
        </button>
      </div>
    </Panel>
  );
}

export function StatusPanel({
  tone,
  headline,
  detail,
  running,
  runningLine,
  restore,
  onBackup,
  children,
}: {
  tone: "ok" | "warn";
  headline: string;
  detail: string;
  running: boolean;
  runningLine: string | undefined;
  restore: { disabled: boolean; onClick: () => void };
  onBackup: () => void;
  children?: ReactNode;
}) {
  return (
    <section
      className={`${PANEL} bk-status--${tone} grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 phone:grid-cols-[auto_minmax(0,1fr)] phone:[align-items:start] phone:gap-3`}
      aria-labelledby="bk-status"
    >
      <span
        className={`grid h-[44px] w-[44px] place-items-center rounded-[50%] phone:h-[36px] phone:w-[36px] ${tone === "ok" ? "bg-accent-2-100 text-accent-2-700" : ICON_WARN}`}
        aria-hidden="true"
      >
        {tone === "ok" ? (
          <CheckCircleIcon size={26} weight="fill" />
        ) : (
          <WarningIcon size={26} weight="fill" />
        )}
      </span>
      <div>
        <h2 className={PANEL_TITLE} id="bk-status">
          {headline}
        </h2>
        <p className={`${PANEL_LEDE} mt-[2px]`}>{detail}</p>
        {runningLine && (
          <p className={RUNNING} role="status">
            <CircleNotchIcon size={14} className="adm-spin" /> {runningLine}
          </p>
        )}
      </div>
      <div className="flex gap-2 phone:col-[1/-1]">
        <button
          type="button"
          className="btn btn-secondary phone:flex-[1_1_0]"
          disabled={restore.disabled}
          onClick={restore.onClick}
        >
          <ArrowCounterClockwiseIcon size={16} /> Restore…
        </button>
        <button
          type="button"
          className="btn btn-primary phone:flex-[1_1_0]"
          disabled={running}
          onClick={onBackup}
        >
          {running ? "Backing up…" : "Back up now"}
        </button>
      </div>
      {children && <div className="col-[1/-1]">{children}</div>}
    </section>
  );
}

function repositoryState(status: BackupStatus): { ok: boolean; text: string } {
  const repository = status.repository;
  if (!repository || repository.missing) return { ok: false, text: "Not found" };
  if (repository.problem) return { ok: false, text: "Can't be read" };
  const check = repository.last_check;
  if (check && !check.ok) return { ok: false, text: "Check failed" };
  return { ok: true, text: check ? `Checked ${when(check.at).split(",")[0]}` : "Not checked yet" };
}

function copyState({ destination, toCheck: found }: Copy): { ok: boolean; text: string } {
  if (found) return { ok: false, text: `${found} file${found === 1 ? "" : "s"} to check` };
  if (destination.short_problem) return { ok: false, text: destination.short_problem };
  if (destination.behind) return { ok: false, text: "Behind" };
  return { ok: true, text: "Up to date" };
}

export function StoragePipeline({
  view,
  now,
  onSetup,
}: {
  view: BackupsOn;
  now: number;
  onSetup: () => void;
}) {
  const { status } = view;
  const repository = status.repository?.path ?? "";
  const stored = repositoryState(status);
  const every = everyLabel(status.interval_hours ?? 12);
  return (
    <Panel
      id="bk-where"
      title="Where your backups are"
      lede="Two steps after every backup. Nothing here ever edits or replaces a file in a destination, so iCloud has nothing to rename."
      aside={
        <button type="button" className="btn btn-secondary" onClick={onSetup}>
          Edit setup
        </button>
      }
    >
      <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)_112px_minmax(0,1fr)_112px_minmax(0,1fr)] [align-items:start] p-0 phone:grid-cols-[minmax(0,1fr)] phone:gap-2">
        <li className={NODE}>
          <span className={NODE_HEAD}>
            <FolderIcon size={18} /> Workspace
          </span>
          <span className={SUB}>The files the app works on.</span>
        </li>
        <li className={ARROW} aria-label={`Step 1: back up, ${every.toLowerCase()}`}>
          <span className={ARROW_STEP}>1</span>
          <span className={ARROW_TEXT}>
            <strong className="text-md text-text">Back up</strong>
            <span>{every}. Only changes are stored, encrypted.</span>
          </span>
          <ArrowRightIcon size={18} className={ARROW_ICON} />
        </li>
        <li className={NODE}>
          <span className={NODE_HEAD}>
            <HardDrivesIcon size={18} /> Backup storage folder
          </span>
          <span className={`${MONO} max-w-full [overflow-wrap:anywhere]`} title={repository}>
            {lastPart(repository)}
          </span>
          <span className={SUB}>
            {status.repository?.snapshots ?? 0} backups. On this computer. Restores read from here.
          </span>
          <Pill tone={stored.ok ? "ok" : "bad"} className="mt-[4px]">
            {stored.text}
          </Pill>
        </li>
        <li className={ARROW} aria-label="Step 2: copy new files one way">
          <span className={ARROW_STEP}>2</span>
          <span className={ARROW_TEXT}>
            <strong className="text-md text-text">Copy</strong>
            <span>New files only, one way. Removed when they expire.</span>
          </span>
          <ArrowRightIcon size={18} className={ARROW_ICON} />
        </li>
        <li className="grid [align-content:start] gap-2">
          {view.copies.length === 0 && (
            <span className={`${NODE} text-sm leading-[1.4] text-neutral-600`}>
              No destinations. A failed disk loses the backups too.
            </span>
          )}
          {view.copies.map((copy) => {
            const d = copy.destination;
            const state = copyState(copy);
            return (
              <span className={NODE} key={d.path}>
                <span className={NODE_HEAD}>
                  <CloudArrowUpIcon size={18} /> {d.name}
                </span>
                <span className={`${MONO} max-w-full [overflow-wrap:anywhere]`} title={d.path}>
                  {lastPart(d.path)}
                </span>
                <span className={SUB}>
                  Copied {d.last_copy ? ago(d.last_copy, now) : "never"}.{" "}
                  {d.icloud ? "iCloud for Windows uploads it from here." : "A complete copy."}
                </span>
                <Pill tone={state.ok ? "ok" : "warn"} className="mt-[4px]">
                  {state.text}
                </Pill>
              </span>
            );
          })}
        </li>
      </ol>
    </Panel>
  );
}

const RESULT: Record<RowResult, { label: string; tone: "ok" | "warn" | "bad"; icon: ReactNode }> = {
  ok: { label: "Backed up", tone: "ok", icon: <CheckCircleIcon size={16} weight="fill" /> },
  partial: { label: "Not copied", tone: "warn", icon: <WarningIcon size={16} weight="fill" /> },
  stopped: { label: "Stopped", tone: "warn", icon: <WarningIcon size={16} weight="fill" /> },
  failed: { label: "Failed", tone: "bad", icon: <XCircleIcon size={16} weight="fill" /> },
};

const KEPT = { recent: "Recent", weekly: "Weekly", monthly: "Monthly" } as const;

export function History({
  entries,
  retention,
  fresh,
  now,
  restoreBusy,
  onRestore,
}: {
  entries: HistoryEntry[];
  retention: RetentionSettings;
  /** The run that just finished, briefly highlighted. */
  fresh: string | undefined;
  now: number;
  restoreBusy: boolean;
  onRestore: (snapshot: string) => void;
}) {
  return (
    <Panel
      id="bk-history"
      title="Backup history"
      lede={`Every backup from the last ${retention.keep_within_days} days, then the latest of each week for ${retention.weekly} weeks and of each month for ${retention.monthly} months.`}
    >
      <table className="bk-table w-full table-fixed border-collapse text-md [&_th]:px-3 [&_th]:pt-0 [&_th]:pb-2 [&_th]:text-left [&_th]:text-sm [&_th]:font-semibold [&_th]:text-neutral-600 [&_th]:border-b [&_th]:border-b-divider [&_td]:py-2 [&_td]:px-3 [&_td]:align-top [&_td]:border-b [&_td]:border-b-divider [&_tr:last-child_td]:[border-bottom:0] [&_.bk-num]:text-right [&_.bk-num]:[font-variant-numeric:tabular-nums] [&_.bk-num]:whitespace-nowrap phone:block phone:[&_tbody]:block phone:[&_colgroup]:hidden phone:[&_thead]:absolute phone:[&_thead]:w-[1px] phone:[&_thead]:h-[1px] phone:[&_thead]:overflow-hidden phone:[&_thead]:[clip-path:inset(50%)] phone:[&_thead]:whitespace-nowrap phone:[&_td]:block phone:[&_td]:p-0 phone:[&_td]:[border:0]">
        <colgroup>
          <col className="w-[200px]" />
          <col />
          <col className="w-[84px]" />
          <col className="w-[122px]" />
          <col className="w-[100px]" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">Result</th>
            <th scope="col" className="bk-num">
              Added
            </th>
            <th scope="col">Kept as</th>
            <th scope="col" aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const { run } = entry;
            const { result, detail } = rowResult(entry);
            const r = RESULT[result];
            const fade = run.started_at === fresh ? " bk-run--fresh" : "";
            return (
              <tr
                key={run.started_at}
                className={`bk-run bk-run--${result}${fade} hover:[&>td]:[background:color-mix(in_srgb,var(--color-text)_3%,transparent)] phone:grid phone:grid-cols-[minmax(0,1fr)_auto] phone:gap-x-3 phone:gap-y-1 phone:py-3 phone:px-0 phone:border-b phone:border-b-divider phone:last:[border-bottom:0] phone:hover:[&>td]:[background:none]`}
              >
                <td className="phone:[grid-area:1/1]">
                  <span className="block font-semibold whitespace-nowrap phone:whitespace-normal">
                    {when(run.started_at)}
                  </span>
                  <span className={SUB}>
                    {ago(run.started_at, now)} · took {duration(run.started_at, run.finished_at)}
                  </span>
                </td>
                <td className="phone:[grid-area:2/1]">
                  <span
                    className={`inline-flex items-center gap-[6px] font-semibold ${RESULT_TONE[r.tone]}`}
                  >
                    {r.icon} {r.label}
                  </span>
                  <span className={`${SUB} mt-[2px]`}>{detail}</span>
                </td>
                <td className="bk-num phone:[grid-area:2/2] phone:text-md phone:before:text-neutral-600 phone:before:content-['Added_']">
                  {bytes(run.data_added)}
                </td>
                <td className="phone:[grid-area:1/2] phone:[justify-self:end]">
                  {entry.kept_as ? (
                    <Pill tone="quiet">{KEPT[entry.kept_as]}</Pill>
                  ) : (
                    <span className={SUB}>
                      {run.snapshot_id ? "No longer kept" : "Nothing saved"}
                    </span>
                  )}
                </td>
                <td className="text-right whitespace-nowrap phone:[grid-area:3/1/4/-1] phone:text-left phone:empty:hidden">
                  {entry.kept_as && run.snapshot_id && (
                    <button
                      type="button"
                      className="btn btn-ghost px-2 phone:ml-[calc(-1*var(--space-2))]"
                      disabled={restoreBusy}
                      onClick={() => onRestore(run.snapshot_id ?? "")}
                    >
                      Restore…
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {entries.length === 0 && <p className={SUB}>No backups yet.</p>}
    </Panel>
  );
}

export function ChangedFilesBanner({
  destination,
  onRepair,
}: {
  destination: DestinationStatus;
  onRepair: () => void;
}) {
  const { name } = destination;
  return (
    <div className="adm-warn mb-4 phone:flex-wrap" role="alert">
      <WarningIcon size={18} />
      <div className="grid min-w-0 gap-2">
        <span>
          <strong>Files in the {name} copy changed after they were copied.</strong> restic never
          changes a file once written, so iCloud, another program or a person did. Copying to {name}{" "}
          has stopped, and nothing there was overwritten.
        </span>
        <ul className="m-0 grid list-none gap-[4px] p-0">
          {destination.changed.map((f) => (
            <li key={f.name} className={CHANGED_ROW}>
              <span className={MONO}>{f.name}</span>
              <Pill tone="warn">Changed</Pill>
              <span className="text-sm phone:col-[1/-1]">
                {bytes(f.expected_size)} when copied, {bytes(f.actual_size)} now
              </span>
            </li>
          ))}
          {destination.unexpected.map((file) => (
            <li key={file} className={CHANGED_ROW}>
              <span className={MONO}>{file}</span>
              <Pill tone="warn">Unexpected</Pill>
              <span className="text-sm phone:col-[1/-1]">
                Not a name restic writes. Probably an iCloud conflict copy.
              </span>
            </li>
          ))}
        </ul>
        <div>
          <button type="button" className="btn btn-secondary" onClick={onRepair}>
            Repair the {name} copy…
          </button>
        </div>
      </div>
    </div>
  );
}

export function RepairDialog({
  destination,
  working,
  error,
  onCancel,
  onRepair,
}: {
  destination: DestinationStatus;
  working: boolean;
  error: string | null;
  onCancel: () => void;
  onRepair: () => void;
}) {
  const { name } = destination;
  const count = destination.changed.length + destination.unexpected.length;
  return (
    <BackupDialog labelledBy="bk-repair-title" onDismiss={working ? null : onCancel}>
      <div>
        <h2 className={DIALOG_TITLE} id="bk-repair-title">
          Repair the {name} copy
        </h2>
        <p className={DIALOG_LEDE}>
          The {count} file{count === 1 ? "" : "s"} move out of the copy into a folder beside it, so
          you can look at them. Nothing is deleted. Then the copy runs again from the backup storage
          folder on this computer.
        </p>
      </div>
      <dl className={FACTS}>
        <dt className={FACT_TERM}>Set aside in</dt>
        <dd className={`${FACT_DETAIL} ${MONO}`}>{lastPart(destination.set_aside ?? "")}</dd>
        <dt className={FACT_TERM}>Copied again</dt>
        <dd className={FACT_DETAIL}>
          {destination.changed.length} file{destination.changed.length === 1 ? "" : "s"},{" "}
          {bytes(destination.changed.reduce((sum, f) => sum + f.expected_size, 0))}
        </dd>
      </dl>
      {working && (
        <p className={RUNNING} role="status">
          <CircleNotchIcon size={14} className="adm-spin" /> Setting files aside and copying…
        </p>
      )}
      {error && (
        <p className={ERROR} role="alert">
          {error}
        </p>
      )}
      <div className={DIALOG_FOOT}>
        <button
          type="button"
          className={`btn btn-ghost ${DIALOG_BUTTON}`}
          onClick={onCancel}
          disabled={working}
        >
          Cancel
        </button>
        <button
          type="button"
          className={`btn btn-primary ${DIALOG_BUTTON}`}
          onClick={onRepair}
          disabled={working}
        >
          Set aside and copy again
        </button>
      </div>
    </BackupDialog>
  );
}
