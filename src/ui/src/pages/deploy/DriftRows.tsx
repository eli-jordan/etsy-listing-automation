import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon } from "@phosphor-icons/react/dist/csr/CaretUp";
import { useState } from "react";
import type { DriftedField } from "./comparison";
import { driftRowId } from "./driftRowAnchor";
import { diffSegments, driftVerdict, paragraphGroups, type DiffSide } from "./driftText";
import { BLOCK_LABEL, DIFF, FOCUS_RING, TEXT_BUTTON } from "./ui";

const FOLD = `block w-full cursor-pointer px-[18px] py-[7px] text-center font-[inherit] leading-[inherit] [font-variant:inherit] [border-inline:0] [border-block:1px_dashed_var(--color-accent-300)] [background:color-mix(in_srgb,var(--color-accent-100)_50%,transparent)] text-sm font-semibold text-accent-800 hover:[background:var(--color-accent-200)] ${FOCUS_RING} phone:min-h-[40px]`;
const CLAMP =
  "max-h-[4.5em] overflow-hidden text-md leading-[1.5] whitespace-pre-wrap [mask-image:linear-gradient(to_bottom,#000_55%,transparent)]";
const SETTING = "dv-setting text-md font-semibold [overflow-wrap:anywhere]";

function Mark({ field }: { field: DriftedField }) {
  return (
    <span className="eyebrow text-accent-700">
      {field.source === "etsy" ? "Changed on Etsy" : "Changed in Printify"}
    </span>
  );
}

function RowLabel({ label, action }: { label: string; action?: React.ReactNode }) {
  return (
    <div className={`${BLOCK_LABEL} min-h-[18px]`}>
      <span className="eyebrow">{label}</span>
      {action}
    </div>
  );
}

function DiffText({ live, after, side }: { live: string; after: string; side: DiffSide }) {
  return diffSegments(live, after, side).map((segment, index) => (
    <span key={index} className={segment.kind === "same" ? undefined : DIFF[segment.kind]}>
      {segment.text}
    </span>
  ));
}

function Comparison({ field, onClose }: { field: DriftedField; onClose: () => void }) {
  const [showAll, setShowAll] = useState(false);
  const where = field.source === "etsy" ? "on Etsy" : "in Printify";

  return (
    <section
      id={driftRowId(field.key)}
      className="[border-block:1px_solid_var(--color-accent-300)] bg-accent-100"
      aria-label={`${field.label} compared with this plan`}
    >
      <div className="flex flex-wrap items-baseline gap-x-[14px] gap-y-[4px] px-[18px] py-[10px] phone:px-3">
        <span className="eyebrow">{field.label}</span>
        <span className="flex-1 min-w-[12em] text-md font-semibold phone:[flex-basis:100%] phone:[order:1] phone:min-w-0">
          {driftVerdict(field.live, field.after, where)}
        </span>
        <button
          type="button"
          className={`inline-flex items-center gap-[4px] ${TEXT_BUTTON} text-sm font-bold hover:underline hover:underline-offset-[3px] ${FOCUS_RING} phone:ml-auto phone:min-h-[36px]`}
          onClick={onClose}
        >
          Close <CaretUpIcon aria-hidden="true" />
        </button>
      </div>
      {paragraphGroups(field.live, field.after).map((group, index) => {
        if (group.type === "diff") {
          return (
            <div key={index} className="dv-row dv-row--text">
              <div className="dv-cell">
                <DiffText live={group.live} after={group.after} side="live" />
              </div>
              <div className="dv-cell">
                <DiffText live={group.live} after={group.after} side="after" />
              </div>
            </div>
          );
        }
        if (showAll) {
          return group.paragraphs.map((text, paragraph) => (
            <div key={`${index}-${paragraph}`} className="dv-row dv-row--text dv-row--quiet">
              <div className="dv-cell">{text}</div>
              <div className="dv-cell">{text}</div>
            </div>
          ));
        }
        const count = group.paragraphs.length;
        return (
          <button key={index} type="button" className={FOLD} onClick={() => setShowAll(true)}>
            {count} identical {count === 1 ? "paragraph" : "paragraphs"}. Show them
          </button>
        );
      })}
    </section>
  );
}

export function DriftTextRow({
  field,
  open,
  onToggle,
}: {
  field: DriftedField;
  open: boolean;
  onToggle: () => void;
}) {
  if (open) return <Comparison field={field} onClose={onToggle} />;
  const valueClass = field.path === "title" ? "text-base font-semibold leading-[1.35]" : CLAMP;

  return (
    <div id={driftRowId(field.key)} className="dv-row dv-row--drift">
      <div className="dv-cell">
        <RowLabel label={field.label} action={<Mark field={field} />} />
        <div className={valueClass}>{field.live}</div>
      </div>
      <div className="dv-cell">
        <RowLabel
          label={field.label}
          action={
            // Stretched over the row, so the whole field is the click target.
            <button
              type="button"
              className="dv-drift-toggle"
              aria-expanded={false}
              aria-label={`Compare ${field.label}`}
              onClick={onToggle}
            >
              Compare
              <CaretDownIcon aria-hidden="true" />
            </button>
          }
        />
        <div className={valueClass}>{field.after}</div>
      </div>
    </div>
  );
}

export function DriftValueRow({ field }: { field: DriftedField }) {
  return (
    <div id={driftRowId(field.key)} className="dv-row dv-row--drift">
      <div className="dv-cell">
        <RowLabel label={field.label} action={<Mark field={field} />} />
        <div className={SETTING}>{field.live}</div>
      </div>
      <div className="dv-cell">
        <RowLabel label={field.label} />
        <div className={SETTING}>{field.after}</div>
      </div>
    </div>
  );
}
