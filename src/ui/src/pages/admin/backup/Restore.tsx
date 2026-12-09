import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useState } from "react";
import type { BackupSnapshot, BackupSnapshots, RestoreStatus } from "../../../api/backup";
import {
  ago,
  bytes,
  joined,
  restoreFigures,
  restoreNote,
  samePath,
  type SubmitFailure,
  when,
} from "./backupText";
import type { RestoreFlow } from "./useRestore";
import { BackupDialog } from "./BackupDialog";
import {
  DIALOG_BUTTON,
  DIALOG_FOOT,
  DIALOG_LEDE,
  DIALOG_TITLE,
  ERROR,
  FACTS,
  FACT_DETAIL,
  FACT_TERM,
  FIELD_CONTROL,
  FIELD_LABEL,
  NOTE,
  NOTE_ICON,
  SUB,
} from "./ui";
import { MONO } from "../Panel";

// bk-strip and bk-strip__text: on a phone a running restore puts its text on a line of its own
// (backup.css).
const STRIP =
  "bk-strip grid grid-cols-[minmax(0,1fr)_200px_auto_auto] items-center gap-3 rounded-sm bg-bg px-4 py-3 text-[14px] phone:grid-cols-[minmax(0,1fr)_auto_auto]";

export function Progress({ value, label }: { value: number; label: string }) {
  return (
    <span
      className="bk-bar block h-[8px] overflow-hidden rounded-pill bg-neutral-200"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
    >
      <span
        className="block h-full rounded-[inherit] bg-accent [transition:width_0.3s_linear] motion-reduce:[transition:none]"
        style={{ width: `${Math.max(2, value * 100)}%` }}
      />
    </span>
  );
}

function RestoreDialog({
  choices,
  initial,
  now,
  onCancel,
  onRestore,
}: {
  choices: BackupSnapshots;
  initial: string | undefined;
  now: number;
  onCancel: () => void;
  onRestore: (snapshot: string, target: string) => Promise<SubmitFailure>;
}) {
  const pick = (id: string | undefined) =>
    choices.snapshots.find((s) => s.id === id) ?? choices.snapshots[0];
  const [snapshot, setSnapshot] = useState(() => pick(initial));
  const [target, setTarget] = useState(() => (snapshot ? snapshot.restore_target : ""));
  const [refusal, setRefusal] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const taken = samePath(target, choices.workspace);

  const choose = (next: BackupSnapshot | undefined) => {
    if (!next) return;
    setSnapshot(next);
    setTarget(next.restore_target);
    setRefusal(null);
  };
  let hint = (
    <span className={SUB}>A new folder. A folder that already has files in it isn't accepted.</span>
  );
  if (taken)
    hint = <span className={ERROR}>That's your live workspace. Choose a new, empty folder.</span>;
  else if (refusal)
    hint = (
      <span className={ERROR} role="alert">
        {refusal}
      </span>
    );
  const submit = async () => {
    if (!snapshot) return;
    setStarting(true);
    setRefusal(await onRestore(snapshot.id, target.trim()));
    setStarting(false);
  };

  return (
    <BackupDialog labelledBy="bk-restore-title" onDismiss={onCancel}>
      <div>
        <h2 className={DIALOG_TITLE} id="bk-restore-title">
          Restore the backup from {snapshot ? when(snapshot.time) : "…"}
        </h2>
        <p className={DIALOG_LEDE}>
          The whole workspace as it was then, written into a new folder. Your current workspace
          isn't changed.
        </p>
      </div>
      <dl className={FACTS}>
        <dt className={FACT_TERM}>Backup</dt>
        <dd className={FACT_DETAIL}>
          <select
            className="min-h-[30px] max-w-full px-[10px] py-[2px]"
            aria-label="Backup to restore"
            value={snapshot?.id}
            onChange={(e) => choose(pick(e.target.value))}
          >
            {choices.snapshots.map((s) => (
              <option key={s.id} value={s.id}>
                {when(s.time)} ({ago(s.time, now)})
              </option>
            ))}
          </select>
        </dd>
        <dt className={FACT_TERM}>Size</dt>
        <dd className={FACT_DETAIL}>
          {bytes(snapshot?.size)} · {snapshot?.files?.toLocaleString("en-GB") ?? "—"} files
        </dd>
        <dt className={FACT_TERM}>Takes</dt>
        {/* No estimate before it starts: the time left shows once restic reports a rate. */}
        <dd className={FACT_DETAIL}>
          A few minutes for a whole workspace. You can keep working while it runs.
        </dd>
      </dl>
      <div className={FIELD_CONTROL}>
        <span className={FIELD_LABEL}>Restore into</span>
        <input
          className={`input ${MONO}`}
          aria-label="Restore into"
          value={target}
          onChange={(e) => {
            setTarget(e.target.value);
            setRefusal(null);
          }}
        />
        {hint}
      </div>
      <p className={NOTE}>
        <InfoIcon size={16} className={NOTE_ICON} />
        <span>Read from the backup storage folder on this computer. Nothing is downloaded.</span>
      </p>
      <div className={DIALOG_FOOT}>
        <button type="button" className={`btn btn-ghost ${DIALOG_BUTTON}`} onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className={`btn btn-primary ${DIALOG_BUTTON}`}
          onClick={() => void submit()}
          disabled={taken || !snapshot || !target.trim() || starting}
        >
          Restore to this folder
        </button>
      </div>
    </BackupDialog>
  );
}

function RestoringDialog({
  restore,
  onHide,
  onStop,
}: {
  restore: RestoreStatus;
  onHide: () => void;
  onStop: () => void;
}) {
  const f = restoreFigures(restore);
  return (
    <BackupDialog labelledBy="bk-restoring-title" onDismiss={onHide}>
      <div>
        <h2 className={DIALOG_TITLE} id="bk-restoring-title">
          Restoring the backup from {when(restore.snapshot_time)}
        </h2>
        <p className={DIALOG_LEDE}>
          Into <span className={MONO}>{restore.target}</span>
        </p>
      </div>
      <div className="grid gap-[6px]" role="status" aria-live="polite">
        <div className="flex items-baseline justify-between">
          <strong className="text-[22px] tabular-nums">{f.pctText}</strong>
          <span className={SUB}>{f.left}</span>
        </div>
        <Progress value={restore.fraction} label="Restore progress" />
        <span className={SUB}>{joined(f.bytes, f.files)}</span>
      </div>
      <p className={NOTE}>
        <InfoIcon size={16} className={NOTE_ICON} />
        <span>
          You can keep working while it runs. Its progress stays on the Backup page, and scheduled
          backups still run. Closing the app stops the restore.
        </span>
      </p>
      <div className={DIALOG_FOOT}>
        <button type="button" className={`btn btn-ghost ${DIALOG_BUTTON}`} onClick={onStop}>
          Stop restore
        </button>
        <button type="button" className={`btn btn-primary ${DIALOG_BUTTON}`} onClick={onHide}>
          Keep working
        </button>
      </div>
    </BackupDialog>
  );
}

function RestoredDialog({ restore, onDone }: { restore: RestoreStatus; onDone: () => void }) {
  const files = restore.files_done ?? restore.files_total;
  return (
    <BackupDialog labelledBy="bk-done-title" onDismiss={onDone}>
      <span
        className="grid h-[44px] w-[44px] place-items-center rounded-[50%] bg-accent-2-100 text-accent-2-700"
        aria-hidden="true"
      >
        <CheckIcon size={24} weight="bold" />
      </span>
      <div>
        <h2 className={DIALOG_TITLE} id="bk-done-title">
          {files == null ? "Restored" : `Restored ${files.toLocaleString("en-GB")} files`}
        </h2>
        <p className={DIALOG_LEDE}>
          The workspace from {when(restore.snapshot_time)} is in this folder:
        </p>
      </div>
      <div className="flex items-center gap-2">
        <input
          className={`input ${MONO} w-auto min-w-0 flex-[1_1_0]`}
          aria-label="Restored folder"
          readOnly
          value={restore.target}
        />
        <button
          type="button"
          className="btn btn-secondary whitespace-nowrap"
          onClick={() => void navigator.clipboard?.writeText(restore.target)}
        >
          <CopyIcon size={16} /> Copy path
        </button>
      </div>
      <div>
        <p className={DIALOG_LEDE}>To use it, either:</p>
        <ol className="m-0 grid gap-[6px] pl-[1.2em] text-[14px]">
          <li>
            Copy the files you need back into your workspace, for example one listing's{" "}
            <code className="font-mono text-[13px]">state.lock.json</code>.
          </li>
          <li>
            Or switch the app to it: set{" "}
            <code className="font-mono text-[13px]">ETSY_LISTINGS_ROOT</code> to this folder and
            restart the app.
          </li>
        </ol>
      </div>
      <div className={DIALOG_FOOT}>
        <button type="button" className={`btn btn-primary ${DIALOG_BUTTON}`} onClick={onDone}>
          Done
        </button>
      </div>
    </BackupDialog>
  );
}

export function Strip({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <div className={STRIP} role="status">
      <span className="bk-strip__text grid min-w-0 gap-[2px]">{children}</span>
      {actions}
    </div>
  );
}

/** A restore that ended badly shows here even under its open dialog. */
function stripShows(flow: RestoreFlow): boolean {
  const { restore } = flow;
  if (restore === null) return false;
  return !flow.dialogOpen || restore.outcome === "failed" || restore.outcome === "stopped";
}

export function RestoreStrip({ flow }: { flow: RestoreFlow }) {
  const { restore } = flow;
  if (restore === null || !stripShows(flow)) return null;
  if (restore.outcome === "running") {
    const f = restoreFigures(restore);
    return (
      <Strip
        actions={
          <>
            <Progress value={restore.fraction} label="Restore progress" />
            <button type="button" className="btn btn-secondary" onClick={flow.show}>
              Show
            </button>
          </>
        }
      >
        <strong>Restoring the backup from {when(restore.snapshot_time)}</strong>
        <span className={SUB}>{joined(f.pctText, f.bytes, f.left)}</span>
      </Strip>
    );
  }
  const done = restore.outcome === "succeeded";
  return (
    <Strip
      actions={
        <>
          {done && (
            <button type="button" className="btn btn-secondary" onClick={flow.show}>
              Show
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            aria-label="Dismiss"
            onClick={() => flow.dismiss(restore)}
          >
            <XIcon size={16} />
          </button>
        </>
      }
    >
      <strong>{restoreNote(restore)}</strong>
      {done && (
        <span
          className={`${SUB} ${MONO} overflow-hidden text-ellipsis whitespace-nowrap phone:whitespace-normal phone:[overflow-wrap:anywhere]`}
        >
          {restore.target}
        </span>
      )}
    </Strip>
  );
}

export function RestoreDialogs({ flow, now }: { flow: RestoreFlow; now: number }) {
  const { restore, picking } = flow;
  return (
    <>
      {picking && (
        <RestoreDialog
          choices={picking.choices}
          initial={picking.snapshot}
          now={now}
          onCancel={flow.cancel}
          onRestore={flow.start}
        />
      )}
      {flow.dialogOpen && restore?.outcome === "running" && (
        <RestoringDialog restore={restore} onHide={flow.hide} onStop={flow.stop} />
      )}
      {flow.dialogOpen && restore?.outcome === "succeeded" && (
        <RestoredDialog restore={restore} onDone={() => flow.dismiss(restore)} />
      )}
    </>
  );
}
