import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { CloudArrowUpIcon } from "@phosphor-icons/react/dist/csr/CloudArrowUp";
import { EyeIcon } from "@phosphor-icons/react/dist/csr/Eye";
import { EyeSlashIcon } from "@phosphor-icons/react/dist/csr/EyeSlash";
import { HardDrivesIcon } from "@phosphor-icons/react/dist/csr/HardDrives";
import { LockKeyIcon } from "@phosphor-icons/react/dist/csr/LockKey";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useEffect, useState } from "react";
import type { BackupStatus, IntervalHours, RetentionSettings } from "../../../api/backup";
import { Panel, MONO } from "../Panel";
import {
  type BackupAnswers,
  connectingLine,
  everyLabel,
  INTERVALS,
  intervalChoice,
  intervalHint,
  type Password,
  nameOf,
  passwordProblem,
  type SubmitFailure,
} from "./backupText";
import {
  ERROR,
  FIELD_CONTROL,
  FIELD_LABEL,
  FOOT,
  FOOT_NOTE,
  READONLY,
  READONLY_ICON,
  RUNNING,
  SUB,
} from "./ui";

const SAVED_NOTE_MS = 4000;

type Row = { id: number; path: string };
let nextRow = 0;
const rows = (paths: string[]): Row[] => paths.map((path) => ({ id: nextRow++, path }));

export function BackupForm({
  mode,
  initial,
  status,
  onCancel,
  onCreate,
  onSave,
}: {
  mode: "create" | "edit";
  initial: BackupAnswers;
  status: BackupStatus;
  onCancel?: () => void;
  onCreate?: (answers: BackupAnswers, password: string) => Promise<SubmitFailure>;
  onSave?: (answers: BackupAnswers, base: BackupAnswers) => Promise<SubmitFailure>;
}) {
  const [base, setBase] = useState(initial);
  const [s, setS] = useState(initial);
  const [destinations, setDestinations] = useState<Row[]>(() => rows(initial.destinations));
  const [password, setPassword] = useState<Password>({
    typed: "",
    repeated: "",
    savedInManager: false,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  useEffect(() => {
    if (!savedNote) return;
    const timer = setTimeout(() => setSavedNote(null), SAVED_NOTE_MS);
    return () => clearTimeout(timer);
  }, [savedNote]);

  const answers: BackupAnswers = { ...s, destinations: destinations.map((d) => d.path) };
  const create = mode === "create";
  const changed = JSON.stringify(answers) !== JSON.stringify(base);
  const minLength = status.password_min_length;
  const ready = create ? createReady(answers, password, minLength) : changed;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const failure = create
      ? await onCreate?.(answers, password.typed)
      : await onSave?.(answers, base);
    setBusy(false);
    if (failure) return setError(failure);
    if (create) return;
    setBase(answers);
    setSavedNote(`Saved to settings.yaml · ${everyLabel(answers.interval_hours).toLowerCase()}`);
  };
  const discard = () => {
    setS(base);
    setDestinations(rows(base.destinations));
    setError(null);
  };

  return (
    <Panel
      id="bk-setup"
      title={create ? "Set up backups" : "Backup settings"}
      lede="Saved to the backup block in settings.yaml. The password goes in the workspace's .env file, never in settings.yaml."
    >
      {savedNote && (
        <div className="adm-save adm-save--ok mb-3" role="status">
          {savedNote}
        </div>
      )}
      <div className="grid gap-4">
        <Field
          label="Backup storage folder"
          hint="On this computer, outside any synced folder. Every backup is stored here first."
        >
          <StorageFolder
            create={create}
            value={s.repository}
            onChange={(repository) => setS({ ...s, repository })}
          />
        </Field>
        <Field
          label="Back up every"
          hint="Counted from the last backup that succeeded, and checked when the app starts."
        >
          <Interval value={s.interval_hours} onChange={(h) => setS({ ...s, interval_hours: h })} />
        </Field>
        <Field
          label="Password"
          hint="Encrypts every backup. Saved as ETSY_LISTINGS_BACKUP_PASSWORD in .env."
        >
          {create ? (
            <PasswordFields value={password} minLength={minLength} onChange={setPassword} />
          ) : (
            <span className={READONLY}>
              <LockKeyIcon size={16} className={READONLY_ICON} /> Set, in .env
            </span>
          )}
        </Field>
        <Field
          label="Copy to"
          hint="After each backup, new files in the backup storage folder are copied one way into each folder. An unavailable one catches up at the next run."
        >
          <Destinations
            value={destinations}
            nameOf={(path) => nameOf(status, path)}
            onChange={setDestinations}
          />
        </Field>
        <Field label="Keep" hint="Older backups are removed once a week.">
          <Keep
            value={s.retention}
            onChange={(retention) => setS((cur) => ({ ...cur, retention }))}
          />
        </Field>
        {busy && create && (
          <p className={RUNNING} role="status">
            <CircleNotchIcon size={14} className="adm-spin" /> {settingUpLine(status)}
          </p>
        )}
        {error && (
          <p className={ERROR} role="alert">
            {error}
          </p>
        )}
        <div className={FOOT}>
          {create && (
            <span className={FOOT_NOTE}>
              The first backup copies the whole workspace and can take 20 minutes or more. Jobs you
              start meanwhile wait until it finishes. If a destination already holds a backup, it is
              connected instead.
            </span>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy || (!create && !changed)}
            onClick={create ? onCancel : discard}
          >
            {create ? "Cancel" : "Discard changes"}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !ready}
            onClick={() => void submit()}
          >
            {create ? "Create and back up now" : "Save"}
          </button>
        </div>
      </div>
    </Panel>
  );
}

function settingUpLine(status: BackupStatus): string {
  const running = status.running;
  if (running?.operation === "connect") return connectingLine(status, running.destination);
  return "Setting up backups…";
}

function createReady(answers: BackupAnswers, password: Password, minLength: number): boolean {
  return (
    passwordProblem(password, minLength) === null &&
    password.savedInManager &&
    answers.repository.trim() !== ""
  );
}

function Field({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[200px_minmax(0,1fr)] gap-4 border-t border-t-divider pt-4 first:pt-0 first:[border-top:0] phone:grid-cols-[minmax(0,1fr)] phone:gap-2">
      <span className={FIELD_LABEL}>
        {label}
        <span className={`${SUB} font-normal`}>{hint}</span>
      </span>
      <div className={FIELD_CONTROL}>{children}</div>
    </div>
  );
}

function StorageFolder({
  create,
  value,
  onChange,
}: {
  create: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  if (!create)
    return (
      <>
        <span className={READONLY}>
          <HardDrivesIcon size={16} className={READONLY_ICON} />{" "}
          <span className="font-mono text-[13px] phone:min-w-0 phone:[overflow-wrap:anywhere]">
            {value}
          </span>
        </span>
        <span className={SUB}>
          Moving it starts a new backup history, so it can&apos;t be changed here.
        </span>
      </>
    );
  return (
    <>
      <input
        className={`input ${MONO}`}
        aria-label="Backup storage folder"
        placeholder="C:\Users\you\shop-backups"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <span className={SUB}>An empty or new folder.</span>
    </>
  );
}

function Interval({
  value,
  onChange,
}: {
  value: IntervalHours;
  onChange: (value: IntervalHours) => void;
}) {
  return (
    <>
      <div className="seg bk-seg" role="radiogroup" aria-label="Back up every">
        {INTERVALS.map((h) => (
          <button
            key={h}
            type="button"
            role="radio"
            aria-checked={value === h}
            className={value === h ? "seg-opt seg-opt--on" : "seg-opt"}
            onClick={() => onChange(h)}
          >
            {intervalChoice(h)}
          </button>
        ))}
      </div>
      <span className={SUB}>{intervalHint(value)}</span>
    </>
  );
}

export function PasswordFields({
  value,
  minLength,
  onChange,
}: {
  value: Password;
  minLength: number;
  onChange: (value: Password) => void;
}) {
  const [show, setShow] = useState(false);
  const problem = passwordProblem(value, minLength);
  const type = show ? "text" : "password";
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 phone:grid-cols-[minmax(0,1fr)]">
        <input
          className="input w-full min-w-0 flex-[1_1_0]"
          type={type}
          aria-label="Password"
          placeholder="Password"
          value={value.typed}
          onChange={(e) => onChange({ ...value, typed: e.target.value })}
        />
        <input
          className="input w-full min-w-0 flex-[1_1_0]"
          type={type}
          aria-label="Repeat password"
          placeholder="Repeat password"
          value={value.repeated}
          onChange={(e) => onChange({ ...value, repeated: e.target.value })}
        />
        <button
          type="button"
          className="btn btn-secondary whitespace-nowrap phone:[justify-self:start]"
          aria-pressed={show}
          onClick={() => setShow(!show)}
        >
          {show ? <EyeSlashIcon size={16} /> : <EyeIcon size={16} />} {show ? "Hide" : "Show"}
        </button>
      </div>
      {value.typed !== "" && problem && <span className={ERROR}>{problem}</span>}
      <label className="m-0 flex cursor-pointer items-start gap-2 text-[13px]">
        <input
          className="mt-[3px] accent-accent"
          type="checkbox"
          checked={value.savedInManager}
          onChange={(e) => onChange({ ...value, savedInManager: e.target.checked })}
        />
        <span>
          I&apos;ve saved this password in my password manager. A backup restored to a new computer
          can&apos;t be opened without it, because the copy of .env inside the backup is encrypted
          too.
        </span>
      </label>
    </>
  );
}

function Destinations({
  value,
  nameOf,
  onChange,
}: {
  value: Row[];
  nameOf: (path: string) => string;
  onChange: (value: Row[]) => void;
}) {
  return (
    <>
      {value.length > 0 && (
        <div className="rounded-md border border-divider bg-bg">
          {value.map((d, index) => (
            <div
              className="relative grid grid-cols-[22px_150px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-[11px] text-[14px] not-first:border-t not-first:border-t-divider phone:grid-cols-[22px_minmax(0,1fr)_auto] phone:gap-y-2 phone:px-3"
              key={d.id}
            >
              <CloudArrowUpIcon size={18} />
              <span className="flex items-center gap-[4px] font-semibold">{nameOf(d.path)}</span>
              <input
                className="input min-h-[32px] overflow-hidden font-mono text-[13px] text-ellipsis whitespace-nowrap phone:col-[1/-1] phone:row-2 phone:w-full"
                aria-label={`Destination ${index + 1} folder`}
                value={d.path}
                onChange={(e) =>
                  onChange(value.map((x) => (x.id === d.id ? { ...x, path: e.target.value } : x)))
                }
              />
              <button
                type="button"
                className="btn btn-ghost"
                aria-label={`Remove destination ${index + 1}`}
                onClick={() => onChange(value.filter((x) => x.id !== d.id))}
              >
                <XIcon size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
      {value.length === 0 && (
        <span className={SUB}>
          No destinations. Backups stay on this computer only, so a failed disk loses them too.
        </span>
      )}
      <div>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onChange([...value, ...rows([""])])}
        >
          <PlusIcon size={16} /> Add destination
        </button>
      </div>
    </>
  );
}

function Keep({
  value,
  onChange,
}: {
  value: RetentionSettings;
  onChange: (value: RetentionSettings) => void;
}) {
  const set = (key: keyof RetentionSettings) => (n: number) => onChange({ ...value, [key]: n });
  return (
    <div className="flex flex-wrap gap-2 text-[14px]">
      <PositiveCountInput
        label="days of every backup"
        value={value.keep_within_days}
        onChange={set("keep_within_days")}
      />
      <PositiveCountInput
        label="weeks, latest each week"
        value={value.weekly}
        onChange={set("weekly")}
      />
      <PositiveCountInput
        label="months, latest each month"
        value={value.monthly}
        onChange={set("monthly")}
      />
    </div>
  );
}

function PositiveCountInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="m-0 inline-flex items-center gap-[6px] rounded-sm border border-divider bg-bg py-[4px] pr-[10px] pl-[4px] phone:flex-[1_1_100%]">
      <input
        className="input min-h-[32px] w-[64px] px-[8px] py-[4px] text-right"
        inputMode="numeric"
        aria-label={label}
        value={value}
        onChange={(e) => {
          const n = Number(e.target.value.replace(/\D/g, ""));
          if (n > 0) onChange(n);
        }}
      />{" "}
      {label}
    </label>
  );
}
