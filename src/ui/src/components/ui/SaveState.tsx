import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { Spinner } from "./Spinner";

/** Where a document's saves stand. `unsaved`: an edit waits for its save (`note` says when).
 * `saved` may say where it went. `conflict`: the file changed on disk, so the page shows its own
 * reload notice and this shows nothing. */
export type SaveStatus =
  | { kind: "idle" }
  | { kind: "unsaved"; note?: string }
  | { kind: "saving" }
  | { kind: "saved"; note?: string }
  | { kind: "error"; message: string }
  | { kind: "conflict"; message: string };

// `adm-save` is the hook phone/admin.css restyles inside the phone's save toast.
const BASE = "adm-save inline-flex items-center gap-[5px] text-sm font-semibold";
const QUIET = `${BASE} whitespace-nowrap text-ink-soft`;

/** The one save indicator: a spinner while saving, a tick once saved, and the failure (an alert)
 * with Retry when `onRetry` is given. `className` is for layout. */
export function SaveState({
  status,
  onRetry,
  className = "",
}: {
  status: SaveStatus;
  onRetry?: () => void;
  className?: string;
}) {
  const at = (look: string) => `${look} ${className}`.trimEnd();
  if (status.kind === "unsaved")
    return (
      <span className={at(QUIET)} role="status">
        {status.note ?? "Not saved yet"}
      </span>
    );
  if (status.kind === "saving")
    return (
      <span className={at(QUIET)} role="status">
        <Spinner /> Saving…
      </span>
    );
  if (status.kind === "saved")
    return (
      <span className={at(`${BASE} whitespace-nowrap text-accent-2-700`)} role="status">
        <CheckCircleIcon size={14} /> {status.note ?? "Saved"}
      </span>
    );
  if (status.kind !== "error") return <span role="status" />;
  return (
    <>
      <span className={at(`${BASE} min-w-[min(20rem,100%)] flex-1 text-danger`)} role="alert">
        <WarningIcon size={14} className="flex-none" />
        <span className="min-w-0 wrap-anywhere whitespace-pre-line">{status.message}</span>
      </span>
      {onRetry && (
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          Retry save
        </button>
      )}
    </>
  );
}
