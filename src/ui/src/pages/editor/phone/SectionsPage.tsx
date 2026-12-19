import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ChatCircleTextIcon } from "@phosphor-icons/react/dist/csr/ChatCircleText";
import { CoinsIcon } from "@phosphor-icons/react/dist/csr/Coins";
import { ImagesIcon } from "@phosphor-icons/react/dist/csr/Images";
import { PaintBrushIcon } from "@phosphor-icons/react/dist/csr/PaintBrush";
import { PaletteIcon } from "@phosphor-icons/react/dist/csr/Palette";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { TextAaIcon } from "@phosphor-icons/react/dist/csr/TextAa";
import { UserFocusIcon } from "@phosphor-icons/react/dist/csr/UserFocus";
import { type ComponentType, type ReactNode, useEffect } from "react";
import { Link } from "react-router-dom";
import { garmentProfilesQuery, templatesQuery } from "../../../api/queries";
import { preferredProof, proofUrl, type Sample } from "../../../api/samples";
import type { LightboxItem } from "../../../components/Lightbox";
import { CARD, GlassDetail } from "../../../phone/GlassDetail";
import { useData } from "../../../shell/query";
import type { ListingDetail, TemplateSummary } from "../../../types";
import { OnePngPerListing } from "../DesignSelect";
import { colourNamesOf, previewTemplate, useSwatches } from "../swatches";
import { ListingHero } from "./ListingHero";
import { useSectionAddress } from "./sectionAddress";
import type { SlideshowEdit } from "./slideshow";
import {
  detailsTitle,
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

/** A picture on a row's strip; a video is a dark tile with ▶, since a picture can't show it. */
interface Thumb {
  url: string;
  video?: boolean;
}

const THUMB = "size-[36px] flex-none rounded-sm";

/** Small pictures under a row's summary: the design files, the gallery's first pictures or a
 * custom listing's proofs. */
function Thumbs({ thumbs, fit }: { thumbs: readonly Thumb[]; fit: "contain" | "cover" }) {
  if (thumbs.length === 0) return null;
  const look = fit === "contain" ? "bg-neutral-100 object-contain p-[2px]" : "object-cover";
  return (
    <span className="flex gap-1" aria-hidden="true">
      {thumbs.map(({ url, video }) =>
        video ? (
          <span
            key={url}
            className={`section-row__video ${THUMB} grid place-items-center bg-neutral-800 text-xs text-bg`}
          >
            <PlayIcon weight="fill" />
          </span>
        ) : (
          <img key={url} className={`${THUMB} ${look}`} src={url} alt="" />
        ),
      )}
    </span>
  );
}

const pictures = (urls: readonly string[]): Thumb[] => urls.map((url) => ({ url }));

/** The preferred proof of each sample that has one. */
function proofThumbs(listing: string, samples: readonly Sample[]): Thumb[] {
  return samples.flatMap((sample) => {
    const proof = preferredProof(sample);
    return proof === null ? [] : [{ url: proofUrl(listing, sample, proof, "thumbnail") }];
  });
}

/** The colours on sale as swatch dots, once their swatches have loaded. */
function Dots({ hexes }: { hexes: readonly string[] }) {
  if (hexes.length === 0) return null;
  const more = hexes.length - ROW_DOTS;
  return (
    <span className="flex items-center gap-[6px]" aria-hidden="true">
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
        className="section-row flex min-h-[72px] items-center gap-3 px-[14px] py-3 text-text no-underline"
        to={to(id)}
        state={{ fromList: true }}
      >
        <span className="section-row__icon grid size-[36px] flex-none place-items-center rounded-[12px] bg-accent-2-100 text-lg text-accent-2-700">
          <Icon weight="bold" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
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
  edit,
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
  /** The slideshow's Edit, where the listing has image addresses (plan P8). */
  edit: SlideshowEdit | undefined;
  /** A custom listing's samples, once loaded (`usePerOrder`). */
  samples: readonly Sample[] | null;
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
    design: template ? <OnePngPerListing /> : <Thumbs thumbs={pictures(designs)} fit="contain" />,
    variants: <Dots hexes={detail.colors.flatMap((colour) => swatches[colour] ?? [])} />,
    images: (
      <Thumbs
        thumbs={items.slice(0, ROW_THUMBS).map((item) => ({
          url: item.placeholderUrl ?? item.url,
          video: item.kind === "video",
        }))}
        fit="cover"
      />
    ),
    details: <span className="truncate text-sm text-ink-soft">{detailsTitle(detail)}</span>,
    customisation: (
      <Thumbs thumbs={proofThumbs(detail.name, samples ?? []).slice(0, ROW_THUMBS)} fit="contain" />
    ),
  };
  const facts: SummaryFacts = {
    profile: profile ?? null,
    samples: samples?.length ?? null,
    proofs: samples?.reduce((sum, sample) => sum + sample.proofs.length, 0) ?? null,
    proposalWaiting,
    template,
  };
  const ids = sectionsFor(template ? "stock" : detail.kind);
  const { ready, total } = readiness(detail.issues, ids);
  return (
    <GlassDetail hero={items.length === 0 ? null : <ListingHero items={items} edit={edit} />}>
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
      {/* The prototype's rows: flush, ruled off edge to edge, in one card. */}
      <ul className={`${CARD} m-0 list-none overflow-hidden p-0`} aria-label="Sections">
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
