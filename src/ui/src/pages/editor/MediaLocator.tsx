import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { useState } from "react";
import { MutedClip } from "../../components/MutedClip";
import { useHoverPlay } from "../../hooks/useHoverPlay";
import { TemplateLocator } from "../../mockups/TemplateLocator";
import { useIsPhone } from "../../phone/usePhone";
import { mediaKind, pictureFor, type MediaOwner } from "../../media";
import type { ListingDetail, MediaFileSummary, TemplateSummary } from "../../types";
import {
  isNullableString,
  isString,
  isStringList,
  useViewState,
  type ViewScope,
} from "./editorView";
import type { Focus } from "./focus";
import { LocatorTemplate } from "./LocatorTemplate";
import { MAX_VIDEOS } from "./mediaEdits";
import { EmptyState } from "../../components/ui/EmptyState";
import { Segmented } from "../../components/ui/Segmented";

interface Props {
  detail: ListingDetail;
  templates: TemplateSummary[];
  local: readonly MediaFileSummary[] | null;
  shared: readonly MediaFileSummary[];
  onToggleTemplate: (template: string, colour: string | null) => void;
  onToggleFile: (ref: string) => void;
  onAddMissingColours: (template: string) => void;
  onToggleSwatchSource: (template: string) => void;
  /** Adds a blank canvas to the gallery; absent where the image editor can't draw one. */
  onAddCanvas?: () => void;
  onFocus: (focus: Focus) => void;
  /** A phone's: a template tapped opens its add screen rather than its colours in the row. */
  onPickTemplate?: (template: string) => void;
  owner?: MediaOwner | null;
  scope?: ViewScope;
}

type LocatorMode = "templates" | "files";

function isLocatorMode(value: unknown): value is LocatorMode {
  return value === "templates" || value === "files";
}

function clipLength(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

interface FileTileProps {
  asset: MediaFileSummary;
  listing: MediaOwner | string | null;
  inListing: boolean;
  unavailable: string | null;
  onToggle: () => void;
  onFocus: () => void;
}

function FileTile({ asset, listing, inListing, unavailable, onToggle, onFocus }: FileTileProps) {
  const { ref: clipRef, play, rest } = useHoverPlay();
  const [length, setLength] = useState<number | null>(null);
  const isVideo = asset.kind === "video";

  return (
    <button
      type="button"
      className={`loc-img${inListing ? " loc-img--in" : ""}${unavailable ? " loc-img--unavailable" : ""}`}
      aria-pressed={inListing}
      aria-describedby={unavailable === null ? undefined : "video-limit"}
      aria-label={asset.name}
      disabled={unavailable !== null}
      title={unavailable ?? undefined}
      onClick={onToggle}
      onMouseEnter={() => {
        onFocus();
        if (isVideo) play();
      }}
      onMouseLeave={isVideo ? rest : undefined}
    >
      <span className="loc-img__face">
        {isVideo ? (
          <>
            <MutedClip
              src={pictureFor(asset.ref, null, "full", listing)}
              clipRef={clipRef}
              onDuration={setLength}
            />
            <span className="loc-img__badge">
              {length === null ? "▶" : `▶ ${clipLength(length)}`}
            </span>
          </>
        ) : (
          <img src={pictureFor(asset.ref, null, "tile", listing)} alt="" loading="lazy" />
        )}
      </span>
      <span className="loc-img__name">{asset.name}</span>
    </button>
  );
}

export function MediaLocator({
  detail,
  templates,
  local,
  shared,
  onToggleTemplate,
  onToggleFile,
  onAddMissingColours,
  onToggleSwatchSource,
  onAddCanvas,
  onFocus,
  onPickTemplate,
  owner,
  scope = null,
}: Props) {
  const phone = useIsPhone();
  const [mode, setMode] = useViewState<LocatorMode>(
    scope,
    "locator-mode",
    "templates",
    isLocatorMode,
  );
  const [query, setQuery] = useViewState(scope, "locator-query", "", isString);
  const [openTemplate, setOpenTemplate] = useViewState<string | null>(
    scope,
    "locator-template",
    null,
    isNullableString,
  );

  const [pills, setPills] = useViewState<string[]>(scope, "locator-labels", [], isStringList);

  const needle = query.toLowerCase();
  const matches = (a: MediaFileSummary) => a.name.toLowerCase().includes(needle);
  const listing = owner === undefined ? detail.name || null : owner;
  const groups = [
    ...(local === null
      ? []
      : [
          {
            label: owner?.kind === "listing-template" ? "This template" : "This listing",
            files: local,
          },
        ]),
    {
      label: "Shared",
      files: shared,
    },
  ].filter((group) => group.files.length > 0);
  const nothingMatches =
    groups.some((g) => g.files.length > 0) && groups.every((g) => !g.files.some(matches));
  const swatchTemplate = detail.etsy.variation_images ?? null;
  const videoLimitReached =
    detail.media.filter((entry) => mediaKind(entry) === "video").length >= MAX_VIDEOS;

  return (
    <div className="locator">
      <div className="locator__head">
        <span className="locator__title">Add media</span>
        <span className="text-2xs text-ink-faint">
          {phone ? "Tap a template to preview it" : "Hover to preview · click to add"}
        </span>
      </div>

      {onAddCanvas !== undefined && (
        <button
          type="button"
          className="btn btn-secondary btn-sm self-start"
          title="A blank white square that the image editor draws on, tied to no colour"
          onClick={onAddCanvas}
        >
          <PlusIcon weight="bold" aria-hidden="true" />
          Add canvas image
        </button>
      )}

      <Segmented
        tabs
        label="Add from"
        className="locator__modes"
        value={mode}
        options={[
          { value: "templates", label: "Mockup templates" },
          { value: "files", label: "Files" },
        ]}
        onChange={(m) => {
          setMode(m);
          setQuery("");
        }}
      />

      {mode === "templates" && (
        <TemplateLocator
          templates={templates}
          query={query}
          onQuery={setQuery}
          pills={pills}
          onPills={setPills}
          row={(t) => (
            <LocatorTemplate
              key={t.name}
              template={t}
              detail={detail}
              open={onPickTemplate === undefined && openTemplate === t.name}
              onToggleOpen={() =>
                onPickTemplate === undefined
                  ? setOpenTemplate((current) => (current === t.name ? null : t.name))
                  : onPickTemplate(t.name)
              }
              swatchTemplate={swatchTemplate}
              actions={{ onToggleTemplate, onAddMissingColours, onToggleSwatchSource, onFocus }}
            />
          )}
        />
      )}

      {mode === "files" && (
        <div className="locator__search">
          <MagnifyingGlassIcon className="locator__glass" weight="bold" />
          <input
            className="input"
            type="text"
            placeholder="Search files…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}

      {mode === "files" && (
        <div className="locator__list">
          {videoLimitReached && (
            <p className="locator__limit" id="video-limit" role="status">
              {MAX_VIDEOS}-video limit reached — remove one before adding another.
            </p>
          )}
          {groups.map((g) => {
            const visible = g.files.filter(matches);
            if (visible.length === 0) return null;
            return (
              <div key={g.label} role="group" aria-label={g.label} className="loc-group">
                <span className="loc-group__label">{g.label}</span>
                {visible.length > 0 && (
                  <div className="loc-images">
                    {visible.map((asset) => (
                      <FileTile
                        key={asset.ref}
                        asset={asset}
                        listing={listing}
                        inListing={detail.media.includes(asset.ref)}
                        unavailable={
                          asset.kind === "video" &&
                          videoLimitReached &&
                          !detail.media.includes(asset.ref)
                            ? `Etsy allows at most ${MAX_VIDEOS} videos per listing`
                            : null
                        }
                        onToggle={() => onToggleFile(asset.ref)}
                        onFocus={() => onFocus({ kind: "file", asset })}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {nothingMatches && <EmptyState>No file matches that search.</EmptyState>}
        </div>
      )}
    </div>
  );
}
