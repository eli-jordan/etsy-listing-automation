import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { type ReactNode, useState } from "react";
import { ErrorText } from "../../../components/ui/ErrorText";
import { errorMessage } from "../../../errors";
import { KINDS } from "../../core/model";
import type { Kind } from "../../core/types";
import { KindIcon } from "./KindIcon";

const kinds = Object.entries(KINDS) as [Kind, { label: string }][];

/** The kind picked for a new variable or field. */
export function KindChoices({ label, onPick }: { label: string; onPick: (kind: Kind) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      {kinds.map(([kind, info]) => (
        <button
          key={kind}
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => onPick(kind)}
        >
          {info.label}
        </button>
      ))}
    </div>
  );
}

/** A listing field or a component variable: its kind, its name and reference path, and its
 * value as `children`. A new name is given on Enter or on leaving the box. */
export function NamedValueCard({
  label,
  kind,
  path,
  onRename,
  onKind,
  onRemove,
  actions,
  children,
}: {
  label: string;
  kind: Kind;
  path: string;
  onRename: (label: string) => void | Promise<void>;
  onKind: (kind: Kind) => void;
  onRemove: () => void;
  /** More buttons before Remove, given whether a rename is still running. */
  actions?: (busy: boolean) => ReactNode;
  children: ReactNode;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const rename = async () => {
    const next = draft?.trim();
    if (busy) return;
    if (!next || next === label) return setDraft(null);
    setBusy(true);
    setError("");
    try {
      await onRename(next);
      setDraft(null);
    } catch (reason) {
      setError(errorMessage(reason, "Couldn't rename it."));
    }
    setBusy(false);
  };
  return (
    <div className="editor-field-card" role="group" aria-label={label}>
      <div className="flex items-center gap-1.5">
        <span className="editor-card-kind" data-kind={kind} title={KINDS[kind].label}>
          <KindIcon kind={kind} />
          <select
            aria-label={`Kind of ${label}`}
            value={kind}
            disabled={busy}
            onChange={(event) => onKind(event.target.value as Kind)}
          >
            {kinds.map(([value, info]) => (
              <option key={value} value={value}>
                {info.label}
              </option>
            ))}
          </select>
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <input
            className="editor-card-name"
            aria-label={`Name of ${label}`}
            value={draft ?? label}
            disabled={busy}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => void rename()}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          <code>{path}</code>
        </span>
        <span className="editor-card-actions">
          {actions?.(busy)}
          <button
            type="button"
            className="btn-icon"
            aria-label={`Remove ${label}`}
            disabled={busy}
            onClick={onRemove}
          >
            <TrashIcon aria-hidden="true" />
          </button>
        </span>
      </div>
      {children}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  );
}
