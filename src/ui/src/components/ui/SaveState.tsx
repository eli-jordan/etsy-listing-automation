import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { CircleNotchIcon } from "@phosphor-icons/react/dist/csr/CircleNotch";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";

/** Where a document's saves stand. `conflict`: the file changed on disk, so the page shows its
 * own reload notice and this shows nothing. */
export type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "error"; message: string }
  | { kind: "conflict"; message: string };

// `adm-save` is the hook phone/admin.css restyles inside the phone's save toast.
const BASE = "adm-save inline-flex items-center gap-[5px] text-[12.5px] font-semibold";
const QUIET = `${BASE} whitespace-nowrap text-ink-60`;

/** The one save indicator: a spinner while saving, a tick once saved, and the failure with
 * Retry when `onRetry` is given. */
export function SaveState({ status, onRetry }: { status: SaveStatus; onRetry?: () => void }) {
  if (status.kind === "saving")
    return (
      <span className={QUIET} role="status">
        <CircleNotchIcon size={14} className="adm-spin" /> Saving…
      </span>
    );
  if (status.kind === "saved")
    return (
      <span className={`${BASE} whitespace-nowrap text-accent-2-700`} role="status">
        <CheckCircleIcon size={14} /> Saved
      </span>
    );
  if (status.kind !== "error") return <span role="status" />;
  return (
    <>
      <span className={`${BASE} min-w-[min(20rem,100%)] flex-1 text-danger`} role="status">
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
