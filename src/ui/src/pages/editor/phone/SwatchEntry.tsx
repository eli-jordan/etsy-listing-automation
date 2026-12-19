import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { DiamondIcon } from "@phosphor-icons/react/dist/csr/Diamond";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { ProhibitIcon } from "@phosphor-icons/react/dist/csr/Prohibit";
import { useCallback, useState } from "react";
import { ActionLink } from "../../../components/ActionLink";
import { MoreSheet } from "../../../components/ui/HeadMore";
import { IconButton } from "../../../components/ui/IconButton";
import type { MenuAnchor } from "../../../components/ui/menuPlace";
import { missingColours, suppliesSwatch } from "../../../media";
import { TemplateLocator, TemplateRow } from "../../../mockups/TemplateLocator";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import type { ListingDetail, TemplateSummary } from "../../../types";
import { swatchFit } from "../mediaEdits";
import { words } from "./imageNames";
import { LOCATOR_SHEET } from "./locatorSheet";

/**
 * The colour swatches' row at the top of a phone's images list: off, it offers to enable them;
 * on, it names the template, counts its photos and has a ⋯ to change it or turn them off. Both
 * open the Add media sheet's template list, limited to colour templates, where a tap chooses.
 */
export function SwatchEntry({
  detail,
  templates,
  onChoose,
  onTurnOff,
}: {
  detail: ListingDetail;
  templates: readonly TemplateSummary[];
  onChoose: (template: string) => void;
  onTurnOff: () => void;
}) {
  const [picking, setPicking] = useState(false);
  const [menu, setMenu] = useState<MenuAnchor | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const current = detail.etsy.variation_images ?? null;
  return (
    <>
      {current === null ? (
        <EnableRow noColours={detail.colors.length === 0} onEnable={() => setPicking(true)} />
      ) : (
        <div className={`${ROW} border-divider`}>
          <DiamondIcon size={20} weight="fill" className="flex-none text-accent" aria-hidden />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-semibold">{`Colour swatches · ${words(current)}`}</span>
            <span className="text-sm text-ink-soft">{photosLine(detail, current)}</span>
          </span>
          <IconButton
            label="Colour swatch actions"
            aria-haspopup="dialog"
            className="flex-none"
            onClick={(event) => setMenu(event.currentTarget.getBoundingClientRect())}
          >
            <DotsThreeIcon weight="bold" aria-hidden="true" />
          </IconButton>
        </div>
      )}
      <MoreSheet open={menu !== null} title="Colour swatches" onClose={closeMenu} anchor={menu}>
        <ActionLink
          icon={<ArrowsClockwiseIcon aria-hidden="true" />}
          onClick={() => setPicking(true)}
        >
          Change template
        </ActionLink>
        <ActionLink icon={<ProhibitIcon aria-hidden="true" />} onClick={onTurnOff}>
          Turn off colour swatches
        </ActionLink>
      </MoreSheet>
      <PhoneSheet
        open={picking}
        title="Choose a swatch template"
        onClose={() => setPicking(false)}
        className={LOCATOR_SHEET}
      >
        {picking && (
          <SwatchPicker
            detail={detail}
            templates={templates}
            onPick={(template) => {
              setPicking(false);
              onChoose(template);
            }}
          />
        )}
      </PhoneSheet>
    </>
  );
}

const ROW = "flex min-h-[64px] items-center gap-3 rounded-[12px] border bg-surface px-4 py-2";

function EnableRow({ noColours, onEnable }: { noColours: boolean; onEnable: () => void }) {
  return (
    <button
      type="button"
      className={`${ROW} border-dashed border-accent text-left font-body font-normal disabled:border-divider disabled:opacity-60`}
      disabled={noColours}
      onClick={onEnable}
    >
      <DiamondIcon size={20} weight="fill" className="flex-none text-accent" aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-text">Enable colour swatches</span>
        <span className="text-sm text-ink-soft">
          {noColours
            ? "Pick colours on Variants first"
            : "A photo beside each colour a buyer picks"}
        </span>
      </span>
      <CaretRightIcon className="flex-none text-ink-faint" aria-hidden="true" />
    </button>
  );
}

/** How many swatch photos there are, and the colours with none: put on sale with the gallery
 * full, or removed by the seller. Etsy leaves their swatches empty. */
function photosLine(detail: ListingDetail, template: string): string {
  const photos = detail.media.filter((entry) => suppliesSwatch(entry, template)).length;
  const count = `${photos} ${photos === 1 ? "photo" : "photos"}`;
  const missing = missingColours(detail.media, detail.colors, template);
  if (missing.length === 0) return count;
  return `${count} · ${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} none`;
}

/** The Add media sheet's template list, its colour templates only. A tap chooses; one whose
 * photos wouldn't fit under Etsy's limit is dimmed and says why. */
function SwatchPicker({
  detail,
  templates,
  onPick,
}: {
  detail: ListingDetail;
  templates: readonly TemplateSummary[];
  onPick: (template: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [pills, setPills] = useState<string[]>([]);
  const current = detail.etsy.variation_images ?? null;
  return (
    <div className="locator">
      <TemplateLocator
        templates={templates.filter((t) => t.kind === "colour-matrix")}
        query={query}
        onQuery={setQuery}
        pills={pills}
        onPills={setPills}
        row={(t) => {
          const badge = pickerBadge(detail, t.name, current);
          const full = badge !== null && badge !== IN_USE;
          return (
            <TemplateRow
              key={t.name}
              template={t}
              open={false}
              dimmed={full}
              badge={badge}
              onToggleOpen={() => {
                if (!full) onPick(t.name);
              }}
            >
              {null}
            </TemplateRow>
          );
        }}
      />
    </div>
  );
}

const IN_USE = "In use";

/** "In use" on the swatch template, and on one whose photos wouldn't fit, the places it needs. */
function pickerBadge(detail: ListingDetail, template: string, current: string | null) {
  if (template === current) return IN_USE;
  const { needs, left } = swatchFit(detail, template);
  if (needs <= left) return null;
  return `needs ${needs} ${needs === 1 ? "place" : "places"}, ${left} left`;
}
