import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUpIcon } from "@phosphor-icons/react/dist/csr/CaretUp";
import { useState } from "react";
import type { DriftedField } from "./comparison";
import { driftRowId } from "./driftRowAnchor";
import { diffSegments, driftVerdict, paragraphGroups, type DiffSide } from "./driftText";

function Mark({ field }: { field: DriftedField }) {
  return (
    <span className="text-[10.5px] font-bold tracking-[0.06em] uppercase text-accent-700">
      {field.source === "etsy" ? "Changed on Etsy" : "Changed in Printify"}
    </span>
  );
}

function RowLabel({ label, action }: { label: string; action?: React.ReactNode }) {
  return (
    <div className="dv-block__label">
      <span className="dv-eyebrow">{label}</span>
      {action}
    </div>
  );
}

function DiffText({ live, after, side }: { live: string; after: string; side: DiffSide }) {
  return diffSegments(live, after, side).map((segment, index) => (
    <span key={index} className={segment.kind === "same" ? undefined : `dv-${segment.kind}`}>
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
      <div className="dv-lens__band">
        <span className="dv-eyebrow">{field.label}</span>
        <span className="flex-1 min-w-[12em] text-[14px] font-semibold phone:[flex-basis:100%] phone:[order:1] phone:min-w-0">
          {driftVerdict(field.live, field.after, where)}
        </span>
        <button type="button" className="dv-textbtn" onClick={onClose}>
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
          <button key={index} type="button" className="dv-fold" onClick={() => setShowAll(true)}>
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
  const valueClass =
    field.path === "title" ? "text-[15px] font-semibold leading-[1.35]" : "dv-clamp";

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
        <div className="dv-setting">{field.live}</div>
      </div>
      <div className="dv-cell">
        <RowLabel label={field.label} />
        <div className="dv-setting">{field.after}</div>
      </div>
    </div>
  );
}
