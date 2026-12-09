import { BackupDialog } from "./BackupDialog";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { LockKeyIcon } from "@phosphor-icons/react/dist/csr/LockKey";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useState } from "react";
import type { BackupWarning } from "../../../api/backup";
import type { RepositoryAction } from "../useWorkspaceSettings";
import { PasswordFields } from "./BackupForm";
import { type Password, passwordProblem } from "./backupText";
import {
  BANNER,
  BANNER_TEXT,
  DIALOG_BUTTON,
  DIALOG_FOOT,
  DIALOG_LEDE,
  DIALOG_TITLE,
  ERROR,
  FIELD_CONTROL,
  FIELD_LABEL,
  NOTE,
  NOTE_ICON,
  READONLY,
  READONLY_ICON,
  RUNNING,
  SUB,
} from "./ui";
import { MONO } from "../Panel";

export type RepositoryMode = RepositoryAction["kind"];

/** A refusal's message; for Create, the destination to connect instead. */
export type Refused = { message: string; connectFrom?: string };

export function MissingRepositoryBanner({
  warning,
  onAction,
}: {
  warning: BackupWarning;
  onAction: (mode: RepositoryMode) => void;
}) {
  return (
    <div className={BANNER} role="alert">
      <WarningIcon size={18} />
      <span className={BANNER_TEXT}>
        <strong>{warning.message}</strong> Create a new, empty repository, or connect one you
        already have, such as a copy in iCloud Drive.
      </span>
      {/* Stacked, so two actions fit beside a long path at 1280 px. */}
      <div className="ml-auto flex flex-none flex-col gap-2 phone:ml-0 phone:flex-row phone:flex-wrap">
        <button type="button" className="btn btn-secondary" onClick={() => onAction("create")}>
          Create a new repository
        </button>
        <button type="button" className="btn btn-secondary" onClick={() => onAction("connect")}>
          Connect an existing repository
        </button>
      </div>
    </div>
  );
}

const TEXT = {
  create: {
    title: "Create a new backup repository",
    lede: "An empty repository for new backups; the next backup is a full one. If a destination still holds a copy of your old backups, connect that copy instead.",
    folder: "New backup storage folder",
    submit: "Create and back up now",
    working: "Creating the repository…",
  },
  connect: {
    title: "Connect an existing repository",
    lede: "The repository is copied to this computer first, so the folder you copy from is only read. A whole repository can take a while to copy.",
    folder: "Copy into",
    submit: "Copy and connect",
    working: "Copying the repository to this computer…",
  },
} as const;

export function RepositoryDialog({
  mode: initialMode,
  repository,
  passwordStored,
  passwordMinLength,
  onCancel,
  onSubmit,
}: {
  mode: RepositoryMode;
  repository: string;
  passwordStored: boolean;
  passwordMinLength: number;
  onCancel: () => void;
  onSubmit: (action: RepositoryAction) => Promise<Refused | null>;
}) {
  const [mode, setMode] = useState(initialMode);
  const text = TEXT[mode];
  const [folder, setFolder] = useState(repository);
  const [source, setSource] = useState("");
  const [password, setPassword] = useState<Password>({
    typed: "",
    repeated: "",
    savedInManager: false,
  });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<Refused | null>(null);
  const edit =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setError(null);
    };

  const given = passwordStored ? null : password.typed;
  let ready = folder.trim() !== "";
  if (mode === "connect")
    ready &&= source.trim() !== "" && (passwordStored || password.typed !== "");
  else
    ready &&=
      passwordStored ||
      (passwordProblem(password, passwordMinLength) === null && password.savedInManager);

  const submit = async () => {
    setWorking(true);
    setError(null);
    const action: RepositoryAction =
      mode === "create"
        ? { kind: "create", body: { repository: folder.trim(), password: given } }
        : {
            kind: "connect",
            body: { source: source.trim(), repository: folder.trim(), password: given },
          };
    const refused = await onSubmit(action);
    setWorking(false);
    setError(refused);
  };

  return (
    <BackupDialog labelledBy="bk-repo-title" onDismiss={working ? null : onCancel}>
      <div>
        <h2 className={DIALOG_TITLE} id="bk-repo-title">
          {text.title}
        </h2>
        <p className={DIALOG_LEDE}>{text.lede}</p>
      </div>
      {mode === "connect" && (
        <div className={FIELD_CONTROL}>
          <span className={FIELD_LABEL}>Copy from</span>
          <input
            className={`input ${MONO}`}
            aria-label="Copy from"
            placeholder="The folder that holds config, data, index, keys and snapshots"
            value={source}
            onChange={(e) => edit(setSource)(e.target.value)}
          />
        </div>
      )}
      <div className={FIELD_CONTROL}>
        <span className={FIELD_LABEL}>{text.folder}</span>
        <input
          className={`input ${MONO}`}
          aria-label={text.folder}
          value={folder}
          onChange={(e) => edit(setFolder)(e.target.value)}
        />
        <span className={SUB}>
          On this computer. A new folder, or an empty one; saved as the backup storage folder.
        </span>
      </div>
      <div className={FIELD_CONTROL}>
        <span className={FIELD_LABEL}>Password</span>
        {passwordStored && (
          <span className={READONLY}>
            <LockKeyIcon size={16} className={READONLY_ICON} /> Set, in .env
          </span>
        )}
        {!passwordStored && mode === "create" && (
          <PasswordFields
            value={password}
            minLength={passwordMinLength}
            onChange={edit(setPassword)}
          />
        )}
        {!passwordStored && mode === "connect" && (
          <input
            className="input"
            type="password"
            aria-label="Password"
            placeholder="The repository's password"
            value={password.typed}
            onChange={(e) => edit(setPassword)({ ...password, typed: e.target.value })}
          />
        )}
      </div>
      {mode === "connect" && (
        <p className={NOTE}>
          <InfoIcon size={16} className={NOTE_ICON} />
          <span>Nothing is saved until the password opens the copy. Then it is saved in .env.</span>
        </p>
      )}
      {working && (
        <p className={RUNNING} role="status">
          <CircleNotchIcon size={14} className="adm-spin" /> {text.working}
        </p>
      )}
      {error && (
        <p className={ERROR} role="alert">
          {error.message}
        </p>
      )}
      {error?.connectFrom && (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            setMode("connect");
            setSource(error.connectFrom ?? "");
            setError(null);
          }}
        >
          Connect this copy instead
        </button>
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
          onClick={() => void submit()}
          disabled={!ready || working}
        >
          {text.submit}
        </button>
      </div>
    </BackupDialog>
  );
}
