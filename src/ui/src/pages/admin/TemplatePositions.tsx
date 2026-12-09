import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useCallback, useRef, useState } from "react";
import type {
  SettingsChanges,
  SettingsOutcome,
  TemplatePositionLimits,
} from "../../api/workspaceSettings";
import { TemplateLimitsDialog } from "./TemplateLimitsDialog";
import { ROWS, toDraft, toLimits } from "./templateLimits";
import { Panel } from "./Panel";
import { Range, SLIDER, SLIDER_STRONG, SLIDER_VALUE } from "./Range";
import { Alert } from "../../components/ui/Alert";

const FOOT_BUTTON = "phone:min-h-[44px] phone:flex-[1_1_0] phone:justify-center";

type Confirmed = Promise<(SettingsOutcome & { revision?: string }) | null>;

const LIMITS_NOTE = (
  <span>
    <strong>Saving changes what every listing's position is checked against.</strong> Widening the
    limits may need Marigold preparation to run again; narrowing blocks any listing whose saved
    position falls outside.
  </span>
);

export function TemplatePositions({
  limits,
  shown,
  onConfirm,
}: {
  limits: TemplatePositionLimits;
  shown: boolean;
  onConfirm: (changes: SettingsChanges) => Confirmed;
}) {
  const [saved, setSaved] = useState(() => toDraft(limits));
  const [draft, setDraft] = useState(saved);
  const [reviewing, setReviewing] = useState(false);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const changed = ROWS.some(({ key }) => draft[key] !== saved[key]);

  const cancel = useCallback(() => {
    setReviewing(false);
    queueMicrotask(() => reviewButton.current?.focus());
  }, []);

  const save = async () => {
    const outcome = await onConfirm({ template_positions: toLimits(draft) });
    if (outcome?.kind === "saved") {
      const next = toDraft(outcome.settings.template_positions);
      setSaved(next);
      setDraft(next);
      setReviewing(false);
      queueMicrotask(() => title.current?.focus());
      return null;
    }
    if (outcome === null || outcome.kind === "stale")
      return (
        "settings.yaml changed on disk since this page loaded it. Nothing was overwritten. " +
        "Reload settings, then make your change again."
      );
    return Object.values(outcome.fieldErrors).join(" ") || outcome.message;
  };

  return (
    <Panel
      id="tl-title"
      title="Template positions"
      titleRef={title}
      lede="How far a listing may move the design away from a mockup template's own box. Mockups only: Printify always prints centred at full size, so keep these small enough that the photo stays honest."
      aside={
        shown &&
        !changed && (
          <span className="adm-save adm-save--ok">
            <CheckCircleIcon size={14} /> Saved
          </span>
        )
      }
    >
      {ROWS.map((row) => (
        <div
          className="grid grid-cols-[200px_minmax(0,1fr)] items-center gap-4 border-t border-t-divider py-2 phone:grid-cols-[minmax(0,1fr)] phone:gap-1 phone:py-3"
          key={row.key}
        >
          <div className="grid gap-[2px] font-semibold phone:grid-cols-[auto_minmax(0,1fr)] phone:items-baseline phone:gap-x-2">
            <span>{row.label}</span>
            <span className="text-sm font-normal text-neutral-600">{row.hint}</span>
          </div>
          <div className={SLIDER}>
            <span className={SLIDER_VALUE} aria-hidden="true">
              <strong className={SLIDER_STRONG}>
                {draft[row.key]}
                {row.unit}
              </strong>
            </span>
            <Range
              min={row.min}
              max={row.max}
              step={row.step}
              value={draft[row.key]}
              aria-label={row.label}
              aria-valuetext={`${draft[row.key]}${row.unit} ${row.hint}`}
              fill={((draft[row.key] - row.min) / (row.max - row.min)) * 100}
              onChange={(event) =>
                setDraft((current) => ({ ...current, [row.key]: Number(event.target.value) }))
              }
            />
          </div>
        </div>
      ))}
      {changed ? (
        <Alert tone="warn" className="mt-3">
          {LIMITS_NOTE}
        </Alert>
      ) : (
        <div className="mt-3 flex items-start gap-2 text-md text-neutral-700">
          <WarningIcon size={18} className="mt-[2px] flex-none" />
          {LIMITS_NOTE}
        </div>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          className={`btn btn-ghost ${FOOT_BUTTON}`}
          disabled={!changed}
          onClick={() => setDraft(saved)}
        >
          Discard
        </button>
        <button
          ref={reviewButton}
          type="button"
          className={`btn btn-primary ${FOOT_BUTTON}`}
          disabled={!changed}
          onClick={() => setReviewing(true)}
        >
          Review and save…
        </button>
      </div>
      {reviewing && (
        <TemplateLimitsDialog saved={saved} draft={draft} onCancel={cancel} onSave={save} />
      )}
    </Panel>
  );
}
