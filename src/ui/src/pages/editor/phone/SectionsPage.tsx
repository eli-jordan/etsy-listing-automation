import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CoinsIcon } from "@phosphor-icons/react/dist/csr/Coins";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { ImagesIcon } from "@phosphor-icons/react/dist/csr/Images";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PaletteIcon } from "@phosphor-icons/react/dist/csr/Palette";
import { TextAaIcon } from "@phosphor-icons/react/dist/csr/TextAa";
import { UserFocusIcon } from "@phosphor-icons/react/dist/csr/UserFocus";
import { type ComponentType, type ReactNode, useEffect } from "react";
import { Link } from "react-router-dom";
import { garmentProfilesQuery, templatesQuery } from "../../../api/queries";
import type { LightboxItem } from "../../../components/Lightbox";
import { GlassDetail, PANEL } from "../../../phone/GlassDetail";
import { useData } from "../../../shell/query";
import type { ListingDetail, TemplateSummary } from "../../../types";
import { colourNamesOf, previewTemplate, useSwatches } from "../swatches";
import { ListingHero } from "./ListingHero";
import { useSectionAddress } from "./sectionAddress";
import {
  readiness,
  SECTION_LABEL,
  type SectionId,
  sectionIssues,
  sectionsFor,
  sectionSummary,
  type SummaryFacts,
} from "./sections";

const ICON: Record<SectionId, ComponentType<{ weight?: "bold"; "aria-hidden"?: boolean }>> = {
  design: PaintBrushIcon,
  variants: PaletteIcon,
  pricing: CoinsIcon,
  images: ImagesIcon,
  details: TextAaIcon,
  customisation: UserFocusIcon,
  messages: ChatCircleTextIcon,
};

const NO_TEMPLATES: TemplateSummary[] = [];

/** How many of the gallery's pictures the Listing images row shows. */
const ROW_THUMBS = 5;
/** How many colour dots the Variants row shows before "+N". */
const ROW_DOTS = 10;

/** Small pictures under a row's summary: the design files, or the gallery's first pictures. */
function Thumbs({ urls, fit }: { urls: readonly string[]; fit: "contain" | "cover" }) {
  if (urls.length === 0) return null;
  const look = fit === "contain" ? "bg-neutral-100 object-contain p-[2px]" : "object-cover";
  return (
    <span className="mt-1 flex gap-1" aria-hidden="true">
      {urls.map((url) => (
        <img key={url} className={`size-[36px] rounded-sm ${look}`} src={url} alt="" />
      ))}
    </span>
  );
}

/** A listing template has no design of its own: each listing a batch makes brings one. */
function EachListingsDesign() {
  return (
    <span className="mt-1 flex items-center gap-2">
      <span
        className="grid size-[36px] place-items-center rounded-sm bg-neutral-100 text-lg text-ink-soft"
        aria-hidden="true"
      >
        <ImageIcon />
      </span>
      <span className="text-sm text-ink-soft">One PNG per listing</span>
    </span>
  );
}

/** The colours on sale as swatch dots, once their swatches have loaded. */
function Dots({ hexes }: { hexes: readonly string[] }) {
  if (hexes.length === 0) return null;
  const more = hexes.length - ROW_DOTS;
  return (
    <span className="mt-1 flex items-center gap-[6px]" aria-hidden="true">
      {hexes.slice(0, ROW_DOTS).map((hex, at) => (
        <span
          key={`${hex}-${at}`}
          className="section-row__dot size-[16px] flex-none rounded-pill [box-shadow:inset_0_0_0_1px_rgb(32_30_29/15%)]"
          style={{ background: hex }}
        />
      ))}
      {more > 0 && <span className="text-xs text-ink-soft">{`+${more}`}</span>}
    </span>
  );
}

function SectionRow({
  id,
  summary,
  issues,
  strip,
}: {
  id: SectionId;
  summary: string;
  issues: number;
  strip: ReactNode;
}) {
  const { to } = useSectionAddress();
  const Icon = ICON[id];
  return (
    <li className="border-b border-b-divider last:border-b-0">
      <Link
        className="section-row flex min-h-[64px] items-center gap-3 py-3 text-text no-underline"
        to={to(id)}
        state={{ fromList: true }}
      >
        <span className="grid size-[40px] flex-none place-items-center rounded-[14px] bg-accent-100 text-lg text-accent-800">
          <Icon weight="bold" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <span className="flex items-center gap-2">
            <span className="section-row__name text-md font-semibold">{SECTION_LABEL[id]}</span>
            {/* Warning-coloured however many block: none stops the save (ADR-0043). */}
            {issues > 0 && <span className="tab-badge tab-badge--warn">{issues}</span>}
          </span>
          <span className="truncate text-sm text-ink-soft">{summary}</span>
          {strip}
        </span>
        <CaretRightIcon className="flex-none text-ink-faint" aria-hidden="true" />
      </Link>
    </li>
  );
}

/**
 * A listing (or listing template) on a phone (spec R1): its gallery as `GlassDetail`'s hero,
 * then a sheet with the editor's head, how many sections are ready, the folded issues banner and
 * a row per section, each opening at its own address.
 */
export function SectionsPage({
  detail,
  template,
  items,
  designs,
  samples,
  proposalWaiting,
  head,
  children,
}: {
  detail: ListingDetail;
  template: boolean;
  items: LightboxItem[];
  /** The Design row's pictures (`designPictures`). */
  designs: readonly string[];
  samples: number | null;
  proposalWaiting: boolean;
  head: ReactNode;
  /** What sits between the readiness line and the rows: the gallery conflict and the issues. */
  children: ReactNode;
}) {
  const profiles = useData(garmentProfilesQuery).data;
  const profile = profiles?.find((p) => p.name === detail.garment_profile);
  const templates = useData(templatesQuery).data ?? NO_TEMPLATES;
  const swatches = useSwatches(
    previewTemplate(profile, templates),
    colourNamesOf(profile, detail.colors),
  );
  const strips: Partial<Record<SectionId, ReactNode>> = {
    design: template ? <EachListingsDesign /> : <Thumbs urls={designs} fit="contain" />,
    variants: <Dots hexes={detail.colors.flatMap((colour) => swatches[colour] ?? [])} />,
    images: (
      <Thumbs
        urls={items.slice(0, ROW_THUMBS).map((item) => item.placeholderUrl ?? item.url)}
        fit="cover"
      />
    ),
  };
  const facts: SummaryFacts = {
    profile: profile ?? null,
    samples,
    proposalWaiting,
    template,
  };
  const ids = sectionsFor(template ? "stock" : detail.kind);
  const { ready, total } = readiness(detail.issues, ids);
  return (
    <GlassDetail hero={items.length === 0 ? null : <ListingHero items={items} />}>
      <HeadRow>{head}</HeadRow>
      <div className="flex flex-col gap-[6px]">
        <span className="text-sm text-ink-soft">{`${ready} of ${total} sections ready`}</span>
        <div className="h-1 overflow-hidden rounded-pill bg-neutral-200">
          <div
            className="h-full rounded-pill bg-accent-2-500"
            style={{ width: `${(ready / total) * 100}%` }}
          />
        </div>
      </div>
      {children}
      <ul className={`${PANEL} m-0 list-none gap-0 py-0`} aria-label="Sections">
        {ids.map((id) => (
          <SectionRow
            key={id}
            id={id}
            summary={sectionSummary(id, detail, facts)}
            issues={sectionIssues(detail.issues, id)}
            strip={strips[id]}
          />
        ))}
      </ul>
    </GlassDetail>
  );
}

/** A section on a screen of its own: the editor's head, which reads the section's name with a
 * way back to the list, over the section's desktop component. */
export function SectionScreen({ head, children }: { head: ReactNode; children: ReactNode }) {
  const { section } = useSectionAddress();
  // A section opens at its top, wherever the list was scrolled to.
  useEffect(() => {
    document.documentElement.scrollTop = 0;
  }, [section]);
  return (
    <>
      <HeadRow>{head}</HeadRow>
      {children}
    </>
  );
}

/** A sideways phone keeps the head on one line: it gives way rather than widening the sheet,
 * and the AI steps' hover cards at its end don't widen the page. */
function HeadRow({ children }: { children: ReactNode }) {
  return <div className="min-w-0 overflow-x-clip">{children}</div>;
}
