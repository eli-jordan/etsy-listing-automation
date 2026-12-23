import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { Spinner } from "./Spinner";
import { SavedAgo, SavedChip, type SavedFile } from "./SavedChip";

/** Where a document's saves stand. `pending`: an edit waits on the seller (a name, leaving the
 * text). `saved` with `savedAt` says how long ago, or a `note` where it went. `conflict`: the file
 * changed on disk, so the page shows its own reload notice and this shows nothing. */
export type SaveStatus =
  | { kind: "idle" }
  | { kind: "pending"; message: string }
  | { kind: "saving" }
  | { kind: "saved"; savedAt?: number; note?: string }
  | { kind: "error"; message: string }
  | { kind: "conflict"; message: string };

// `adm-save` is the hook phone/admin.css restyles inside the phone's save toast.
const BASE = "adm-save inline-flex items-center gap-[5px] text-sm font-semibold";
const QUIET = `${BASE} whitespace-nowrap text-ink-soft`;

/** The one save indicator: a spinner while saving, a tick (and how long ago) once saved, and
 * the failure (an alert) with Retry when `onRetry` is given. `file` makes the saved tick a chip
 * naming the file it was written to. `className` is for layout. */
export function SaveState({
  status,
  onRetry,
  file,
  className = "",
}: {
  status: SaveStatus;
  onRetry?: () => void;
  file?: SavedFile;
  className?: string;
}) {
  const at = (look: string) => `${look} ${className}`.trimEnd();
  if (status.kind === "saving")
    return (
      <span className={at(QUIET)} role="status">
        <Spinner /> Saving…
      </span>
    );
  if (status.kind === "saved") {
    const { savedAt } = status;
    if (savedAt !== undefined && file) return <SavedChip {...file} savedAt={savedAt} />;
    return (
      <span className={at(`${BASE} whitespace-nowrap text-accent-2-700`)} role="status">
        <CheckCircleIcon size={14} />{" "}
        {savedAt === undefined ? (status.note ?? "Saved") : <SavedAgo savedAt={savedAt} />}
      </span>
    );
  }
  if (status.kind === "pending")
    return (
      <span className={at(`${BASE} text-ink-soft`)} role="status">
        {status.message}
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
