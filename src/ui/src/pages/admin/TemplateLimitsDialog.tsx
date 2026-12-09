import { useEffect, useRef, useState } from "react";
import { client, dataOf } from "../../api/client";
import type { TemplatePositionImpact } from "../../api/workspaceSettings";
import { errorMessage } from "../../errors";
import { useData } from "../../shell/query";
import { type LimitDraft, ROWS, toLimits } from "./templateLimits";
import { AlarmDialog, DIALOG_BODY, DIALOG_BUTTON, DIALOG_FACTS, DIALOG_FOOT } from "./AlarmDialog";
import type { SubmitFailure } from "./backup/backupText";

type Impact =
  | { kind: "loading" }
  | { kind: "read"; impact: TemplatePositionImpact }
  | { kind: "failed"; message: string };

const LOADING: Impact = { kind: "loading" };

export function TemplateLimitsDialog({
  saved,
  draft,
  onCancel,
  onSave,
}: {
  saved: LimitDraft;
  draft: LimitDraft;
  onCancel: () => void;
  onSave: () => Promise<SubmitFailure>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const [candidate] = useState(() => toLimits(draft));

  useEffect(() => keep.current?.focus(), []);
  const impact =
    useData({
      queryKey: ["template-position-impact", candidate],
      queryFn: (): Promise<Impact> =>
        dataOf(
          client.POST("/api/admin/settings/template-positions/impact", {
            body: { limits: candidate },
          }),
        ).then(
          (read) => ({ kind: "read", impact: read }),
          (reason: unknown) => ({
            kind: "failed",
            message: errorMessage(reason, "the read failed"),
          }),
        ),
    }).data ?? LOADING;

  const inference = impact.kind === "read" ? impact.impact.templates_needing_inference : [];
  const changes = ROWS.filter(({ key }) => saved[key] !== draft[key]).map(
    ({ key, label, unit }) => `${label}: ${saved[key]}${unit} → ${draft[key]}${unit}`,
  );

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const failure = await onSave().catch((reason: unknown) =>
      errorMessage(reason, "Could not save settings.yaml"),
    );
    if (failure !== null) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <AlarmDialog
      titleId="tl-confirm"
      title={inference.length > 0 ? `Refit ${templates(inference.length)}?` : "Save new limits?"}
      lede={
        inference.length > 0
          ? "It runs in the background. You can keep working."
          : "Listings are checked against them the next time they render or deploy."
      }
      onCancel={onCancel}
    >
      <div className={DIALOG_BODY}>
        <ul className={DIALOG_FACTS}>
          <li>
            <strong>{changes.join("; ")}.</strong>
            {inference.length > 0 && (
              <>
                {" "}
                {listed(inference)} {inference.length === 1 ? "needs its" : "need their"}{" "}
                preparation extended to cover the wider limits; the Marigold model runs once per
                template in the background.
              </>
            )}
          </li>
          <li>
            <Outside impact={impact} />
          </li>
        </ul>
        {error !== null && (
          <p className="text-sm text-danger" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={DIALOG_FOOT}>
        <button
          ref={keep}
          type="button"
          className={`btn btn-ghost ${DIALOG_BUTTON}`}
          onClick={onCancel}
        >
          Keep current limits
        </button>
        <button
          type="button"
          className={`btn btn-primary ${DIALOG_BUTTON}`}
          disabled={busy || impact.kind === "loading"}
          onClick={() => void confirm()}
        >
          {inference.length > 0 ? "Save and refit" : "Save"}
        </button>
      </div>
    </AlarmDialog>
  );
}

function Outside({ impact }: { impact: Impact }) {
  if (impact.kind === "loading") return <span role="status">Checking saved positions…</span>;
  if (impact.kind === "failed")
    return (
      <>
        <strong>Could not check saved positions.</strong> {impact.message}. The next plan still
        blocks any listing outside the new limits.
      </>
    );
  const { outside } = impact.impact;
  if (outside.length === 0)
    return (
      <>
        <strong>Nothing else changes.</strong> Saved positions stay as they are; none fall outside
        the new limits.
      </>
    );
  return (
    <>
      <strong>
        {outside.length === 1 ? "1 listing falls" : `${outside.length} listings fall`} outside the
        new limits:
      </strong>{" "}
      {listed(outside.map((row) => row.listing))}; they will block deploying until edited.
    </>
  );
}

function templates(count: number): string {
  return count === 1 ? "1 Marigold template" : `${count} Marigold templates`;
}

const listFormat = new Intl.ListFormat("en-GB", { type: "conjunction" });

function listed(names: readonly string[]): string {
  return listFormat.format(names);
}
