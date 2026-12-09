import { marigoldMapsReady } from "./preparationLabel";
import type { PreparationJob } from "../api/preparation";
import { useMemo, useState } from "react";
import { templateThumbnailUrl } from "../api/calibrator";
import { LabelSearch } from "./LabelSearch";
import { holdsLabels } from "./labelRules";
import { HEADING, PILL, pill } from "./calibratorUi";
import type { TemplateKind, TemplateSummary } from "../types";

const KIND_LABELS: Record<TemplateKind, string> = {
  "colour-matrix": "Colour Matrix",
  multiple: "Multiple",
  single: "Single",
};

const THUMB = `h-[30px] w-[26px] flex-none rounded-sm bg-neutral-200 object-cover [.mg-frame_&]:h-[58px] [.mg-frame_&]:w-[48px] [.tsheet_&]:size-[52px] phone-landscape:[.tsheet_&]:size-[44px]`;

const ITEM = `flex w-full items-center gap-2 rounded-md border p-2 text-left font-body hover:border-accent [.mg-frame_&]:[align-items:start] [.tsheet_&]:min-h-[64px] [.tsheet_&]:justify-start phone-landscape:[.tsheet_&]:min-h-[56px] phone-landscape:[.tsheet_&]:py-[4px]`;
const ACTIVE = "border-accent [box-shadow:inset_0_0_0_1px_var(--color-accent)]";

/** The rail's meta lines, larger in the phone's sheet. */
const TSHEET_SMALL = "[.tsheet_&]:text-sm";

const RAIL_PILL = `${PILL} [.tsheet_&]:min-h-[36px] [.tsheet_&]:px-[14px] [.tsheet_&]:py-0 [.tsheet_&]:text-md`;

/** Rows per group before "+ N more", so a big workspace keeps the calibrate button on screen. */
const VISIBLE_LIMIT = 5;

type StatusFilter = "needs" | "all" | "done";

function needsCalibration(t: TemplateSummary): boolean {
  return t.renderer === "marigold"
    ? Boolean(t.maps && !marigoldMapsReady(t.maps))
    : t.status === "needs-calibration";
}

function countLabel(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function describe(t: TemplateSummary): string {
  const kind = t.kind ? KIND_LABELS[t.kind] : null;
  if (t.renderer === "marigold") return kind ?? "Unknown";
  if (needsCalibration(t)) {
    const reason = t.status_reason ?? "not calibrated";
    return kind ? `${kind} · ${reason}` : reason;
  }
  return `${kind ?? "Unknown"} · ${countLabel(t.colours.length, "colour")}`;
}

function mapsLabel(maps: TemplateSummary["maps"]): string {
  if (!maps) return "Checking maps";
  return marigoldMapsReady(maps) ? "Ready" : "Needs maps";
}

function queueStatus(jobs: PreparationJob[], name: string): string | null {
  const job = jobs.find((candidate) => candidate.template === name);
  if (!job) return null;
  return job.phase === "queued" ? "Queued" : "Preparing";
}

function jobLabel(job: PreparationJob): string {
  if (job.phase === "queued") return "Queued";
  return job.kind === "rebuild" ? "Rebuilding maps" : "Preparing";
}

/** `/thumbnail` 404s for a template directory with no photo yet; a blank tile
 * stops the browser drawing its broken-image icon. */
function Thumb({ name }: { name: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        className={`template-rail__thumb template-rail__thumb--empty ${THUMB} block border border-dashed border-neutral-400`}
      />
    );
  }
  return (
    <img
      className={`template-rail__thumb ${THUMB}`}
      src={templateThumbnailUrl(name)}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

interface RowProps {
  preparationStatus?: string | null;
  template: TemplateSummary;
  selected: boolean;
  onSelect: (name: string) => void;
}

function Row({ template, selected, onSelect, preparationStatus }: RowProps) {
  const needs = needsCalibration(template);
  const classes = ["template-rail__item", ITEM];
  if (selected) classes.push("template-rail__item--active", ACTIVE);
  else
    classes.push(
      needs ? "border-[color-mix(in_srgb,var(--color-accent)_55%,transparent)]" : "border-divider",
    );
  classes.push(
    needs
      ? "[background:color-mix(in_srgb,var(--color-accent)_7%,var(--color-neutral-100))]"
      : "[background:var(--color-neutral-100)]",
  );
  return (
    <button
      type="button"
      className={classes.join(" ")}
      data-template={template.name}
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(template.name)}
    >
      <Thumb name={template.name} />
      <span className="flex flex-col min-w-0 phone:[.tsheet_&]:flex-1">
        <span className="[.mg-frame_&]:text-sm text-sm font-semibold overflow-hidden text-ellipsis whitespace-nowrap phone:[.tsheet_&]:text-md phone:[.tsheet_&]:whitespace-normal phone:[.tsheet_&]:wrap-anywhere">
          {template.name}
        </span>
        <span className={`truncate text-2xs text-ink-soft ${TSHEET_SMALL}`}>
          {describe(template)}
        </span>
        <span
          className={`truncate text-2xs ${TSHEET_SMALL} ${template.labels.length === 0 ? "text-ink-faint italic" : "text-accent-700"}`}
        >
          {template.labels.length > 0 ? template.labels.join(" · ") : "No labels"}
        </span>
        {template.renderer === "marigold" && (
          <span
            className={`mg-rail-state mt-1 block text-xs font-semibold ${marigoldMapsReady(template.maps) ? "text-accent-2-800" : "text-accent-800"}`}
          >
            {preparationStatus || mapsLabel(template.maps)}
          </span>
        )}
      </span>
    </button>
  );
}

interface GroupProps {
  jobs?: PreparationJob[];
  selectedPreparationStatus?: string | null;
  heading: string;
  templates: TemplateSummary[];
  selected: string | null;
  onSelect: (name: string) => void;
}

function Group({
  heading,
  templates,
  selected,
  onSelect,
  jobs = [],
  selectedPreparationStatus,
}: GroupProps) {
  const [expanded, setExpanded] = useState(false);
  if (templates.length === 0) return null;

  const hidden = expanded ? 0 : Math.max(0, templates.length - VISIBLE_LIMIT);
  const visible = expanded ? templates : templates.slice(0, VISIBLE_LIMIT);

  return (
    <section className="template-rail__group mt-2 flex flex-col gap-1">
      <h2 className={`template-rail__heading ${HEADING}`}>{`${heading} · ${templates.length}`}</h2>
      {visible.map((t) => (
        <Row
          key={t.name}
          template={t}
          selected={t.name === selected}
          onSelect={onSelect}
          preparationStatus={
            t.name === selected ? (selectedPreparationStatus ?? null) : queueStatus(jobs, t.name)
          }
        />
      ))}
      {hidden > 0 && (
        <button
          type="button"
          className="text-center font-body text-xs text-ink-soft [background:transparent] [border:none] hover:text-accent [.tsheet_&]:min-h-[44px] [.tsheet_&]:text-md"
          onClick={() => setExpanded(true)}
        >
          {`+ ${hidden} more`}
        </button>
      )}
    </section>
  );
}

function RailGroups({
  shown,
  marigold,
  selected,
  onSelect,
  jobs,
  selectedPreparationStatus,
}: {
  shown: TemplateSummary[];
  marigold: boolean;
  selected: string | null;
  onSelect: (name: string) => void;
  jobs: PreparationJob[];
  selectedPreparationStatus: string | null;
}) {
  if (shown.length === 0)
    return (
      <p className="template-rail__empty text-center text-xs text-ink-soft">No templates match.</p>
    );
  if (marigold) {
    return (
      <Group
        heading="Templates"
        templates={shown}
        selected={selected}
        onSelect={onSelect}
        jobs={jobs}
        selectedPreparationStatus={selectedPreparationStatus}
      />
    );
  }
  return (
    <>
      <Group
        heading="Needs calibration"
        templates={shown.filter(needsCalibration)}
        selected={selected}
        onSelect={onSelect}
      />
      <Group
        heading="Calibrated"
        templates={shown.filter((t) => !needsCalibration(t))}
        selected={selected}
        onSelect={onSelect}
      />
    </>
  );
}

interface TemplateRailProps {
  selectedPreparationStatus?: string | null;
  jobs?: PreparationJob[];
  templates: TemplateSummary[];
  selected: string | null;
  onSelect: (name: string) => void;
}

export function TemplateRail({
  templates,
  selected,
  onSelect,
  jobs = [],
  selectedPreparationStatus,
}: TemplateRailProps) {
  const marigold = templates.some((t) => t.renderer === "marigold");
  const [pills, setPills] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [kind, setKind] = useState<TemplateKind | null>(null);

  const outstanding = useMemo(() => templates.filter(needsCalibration), [templates]);
  const isReady = (t: TemplateSummary) =>
    t.renderer === "marigold" ? marigoldMapsReady(t.maps) : !needsCalibration(t);
  const doneCount = templates.filter(isReady).length;
  const nextToCalibrate = outstanding.find((template) => template.renderer !== "marigold") ?? null;

  const filtered = useMemo(
    () =>
      templates.filter((t) => {
        if (status === "needs" && !needsCalibration(t)) return false;
        if (status === "done" && !isReady(t)) return false;
        return !kind || t.kind === kind;
      }),
    [templates, status, kind],
  );
  const labelLists = useMemo(() => filtered.map((t) => t.labels), [filtered]);
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return filtered.filter(
      (t) => holdsLabels(t.labels, pills) && t.name.toLowerCase().includes(term),
    );
  }, [filtered, pills, search]);

  return (
    <nav
      className="template-rail sticky top-4 flex flex-col gap-2 [.tsheet_&]:static"
      aria-label="Templates"
    >
      {nextToCalibrate && (
        <div className="template-rail__banner flex flex-col items-start gap-2 rounded-md border border-accent bg-[color-mix(in_srgb,var(--color-accent)_9%,transparent)] p-3">
          <p className="m-0 text-sm font-semibold text-accent-700">
            {`${countLabel(outstanding.length, "template")} need${
              outstanding.length === 1 ? "s" : ""
            } calibration`}
          </p>
          <button
            type="button"
            className="btn btn-primary [.tsheet_&]:min-h-[44px]"
            onClick={() => onSelect(nextToCalibrate.name)}
          >
            Calibrate next →
          </button>
        </div>
      )}

      <LabelSearch
        items={labelLists}
        on={pills}
        onOn={setPills}
        query={search}
        onQuery={setSearch}
      />

      <div className="template-rail__filters flex flex-wrap gap-1 [.tsheet_&]:gap-2">
        {(
          [
            ["all", `All ${templates.length}`],
            ["needs", `${marigold ? "Needs maps" : "Needs calibration"} ${outstanding.length}`],
            ["done", `${marigold ? "Ready" : "Done"} ${doneCount}`],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`${RAIL_PILL} ${pill(status === value)}`}
            aria-pressed={status === value}
            onClick={() => setStatus(value)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="template-rail__filters flex flex-wrap gap-1 [.tsheet_&]:gap-2">
        {(Object.keys(KIND_LABELS) as TemplateKind[]).map((value) => (
          <button
            key={value}
            type="button"
            className={`${RAIL_PILL} ${pill(kind === value)}`}
            aria-pressed={kind === value}
            onClick={() => setKind((current) => (current === value ? null : value))}
          >
            {KIND_LABELS[value]}
          </button>
        ))}
      </div>

      <RailGroups
        shown={shown}
        marigold={marigold}
        selected={selected}
        onSelect={onSelect}
        jobs={jobs}
        selectedPreparationStatus={selectedPreparationStatus ?? null}
      />
      {jobs.length > 0 && (
        <section className="mg-queue mt-2 border-t border-t-divider pt-3">
          <h2 className={`template-rail__heading ${HEADING}`}>Preparation queue</h2>
          {jobs.map((job) => (
            <button
              className="mg-queue-entry flex w-full justify-between gap-2 rounded-none [border-color:currentcolor_currentcolor_var(--color-divider)] [border-style:none_none_solid] [border-width:0_0_1px] [background:transparent] px-0 py-2 text-left font-body text-xs [.tsheet_&]:min-h-[44px] [.tsheet_&]:text-md"
              type="button"
              key={job.id}
              onClick={() => onSelect(job.template)}
            >
              <span>{job.template}</span>
              <span>{jobLabel(job)}</span>
            </button>
          ))}
        </section>
      )}
    </nav>
  );
}
