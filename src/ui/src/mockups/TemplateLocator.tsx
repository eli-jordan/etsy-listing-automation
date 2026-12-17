import { type ReactNode, useMemo } from "react";
import { templateThumbnailUrl } from "../api/calibrator";
import { holdsLabels } from "../components/labelRules";
import { LabelSearch } from "../components/LabelSearch";
import type { TemplateSummary } from "../types";
import { EmptyState } from "../components/ui/EmptyState";

/**
 * The calibrated templates, found by label pills and a title search, each
 * row drawn by `row` (technical design, *UI*, shared components: the Listing
 * Images locator and the mockup picker). The caller keeps the search, so the
 * Images tab can remember it per listing.
 */
export function TemplateLocator({
  templates,
  query,
  onQuery,
  pills,
  onPills,
  row,
}: {
  templates: readonly TemplateSummary[];
  query: string;
  onQuery: (query: string) => void;
  pills: string[];
  onPills: (pills: string[]) => void;
  row: (template: TemplateSummary) => ReactNode;
}) {
  const calibrated = useMemo(() => templates.filter((t) => t.status === "calibrated"), [templates]);
  const labelLists = useMemo(() => calibrated.map((t) => t.labels), [calibrated]);
  const term = query.trim().toLowerCase();
  const filtered = calibrated.filter(
    (t) => holdsLabels(t.labels, pills) && t.name.toLowerCase().includes(term),
  );
  return (
    <>
      <LabelSearch items={labelLists} on={pills} onOn={onPills} query={query} onQuery={onQuery} />
      <div className="locator__result" role="status">
        {`${filtered.length} of ${calibrated.length} template${calibrated.length === 1 ? "" : "s"}`}
      </div>
      <div className="locator__list">
        {filtered.map(row)}
        {filtered.length === 0 && <EmptyState>No template matches.</EmptyState>}
      </div>
    </>
  );
}

/** One template in the locator: its thumbnail, name and labels, a badge, and
 * the body it opens to. */
export function TemplateRow({
  template,
  open,
  onToggleOpen,
  onHover,
  badge,
  dimmed = false,
  children,
}: {
  template: TemplateSummary;
  open: boolean;
  onToggleOpen: () => void;
  onHover?: () => void;
  badge: string | null;
  /** A template that cannot be used here, as the mockup picker's with no photo in the colour. */
  dimmed?: boolean;
  children: ReactNode;
}) {
  const classes = ["loc-tmpl", open ? "loc-tmpl--open" : "", dimmed ? "loc-tmpl--dimmed" : ""];
  return (
    <div className={classes.filter(Boolean).join(" ")}>
      <div className="loc-tmpl__head" onClick={onToggleOpen} onMouseEnter={onHover}>
        <span className="size-[30px] flex-none rounded-sm bg-neutral-200 overflow-hidden [&_img]:w-full [&_img]:h-full [&_img]:object-cover [&_img]:block [.loc-tmpl--dimmed_&]:[&_img]:opacity-[0.45]">
          <img src={templateThumbnailUrl(template.name)} alt="" loading="lazy" decoding="async" />
        </span>
        <span className="flex-1 min-w-0">
          <span className="loc-tmpl__name">{template.name}</span>
          <span
            className={`loc-tmpl__labels${template.labels.length === 0 ? " text-ink-faint" : ""}`}
          >
            {template.labels.length > 0 ? template.labels.join(" · ") : "No labels"}
          </span>
        </span>
        {badge !== null && <span className="loc-tmpl__count">{badge}</span>}
        <span className="text-2xs text-ink-faint" aria-hidden="true">
          {open ? "▾" : "▸"}
        </span>
      </div>

      {open && <div className="loc-tmpl__body">{children}</div>}
    </div>
  );
}
