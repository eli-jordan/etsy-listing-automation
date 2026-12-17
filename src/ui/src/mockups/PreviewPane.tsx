import { type ReactNode, useState } from "react";
import { PositionControls, PositionNote } from "../pages/editor/positions/PositionControls";
import { PositionStage } from "../pages/editor/positions/PositionStage";
import type { LiveSource } from "../pages/editor/positions/useLiveScene";
import type { Positioning } from "../pages/editor/positions/usePositioning";
import type { FocusView } from "../pages/editor/focus";
import { useWait } from "../telemetry/waits";

/** What the pane shows: a picture or clip, its title, file and notes. */
export type PaneView = Pick<FocusView, "title" | "path" | "picture" | "kind" | "notes">;

/** A click on the picture: what it does, and its tooltip. */
export interface PaneOpener {
  title: string;
  onOpen: () => void;
}

/**
 * The preview with *Adjust position* (technical design, *UI*, shared
 * components): the Listing Images pane and the mockup picker's. A picture
 * turns into the Position stage while `positioning` is on.
 */
export function PreviewPane({
  view,
  placeholder = null,
  positioning,
  source,
  opener,
  emptyText,
  phone,
  adjustScreen,
  actions,
}: {
  view: PaneView | null;
  /** Already-cached tile preview shown behind the full-res image until it finishes decoding. */
  placeholder?: string | null;
  positioning: Positioning | null;
  source: LiveSource | null;
  opener: PaneOpener;
  emptyText: string;
  phone: boolean;
  /** The foot stays the same with the switch on or off, so no `actions`
   * appear as it turns off. */
  adjustScreen: boolean;
  /** The foot's own buttons, hidden while adjusting. */
  actions: ReactNode;
}) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const adjusting = positioning?.on === true ? positioning : null;
  const stageBackdrop =
    placeholder !== null &&
    placeholder.includes("/scene-preview?") &&
    view?.kind === "image" &&
    loadedSrc !== view.picture
      ? {
          backgroundImage: `url("${placeholder}")`,
          backgroundPosition: "center",
          backgroundRepeat: "no-repeat",
          backgroundSize: "contain",
        }
      : undefined;
  return (
    <div className="preview-pane phone:[.adjust-screen_&]:flex-1 phone:[.adjust-screen_&]:min-h-0 phone:[.adjust-screen_&]:flex phone:[.adjust-screen_&]:flex-col phone:[.adjust-screen_&]:gap-3">
      <div className="preview-stage preview-stage--large phone:min-h-[280px] phone:[.images-tab_&]:h-auto phone:[.images-tab_&]:min-h-0 phone:[.images-tab_&]:aspect-[1] phone:[.images-tab_&:has(>.image-placeholder)]:aspect-auto phone:[.images-tab_&:has(>.image-placeholder)]:min-h-[96px] phone:[.images-tab_&_img]:max-h-full phone:[.images-tab_&_video]:max-h-full phone:[.adjust-screen_&]:flex-[1_1_0] phone:[.adjust-screen_&]:min-h-0 phone:[.adjust-screen_&]:h-auto phone:[.adjust-screen_&]:p-0 phone:[.adjust-screen_&]:[background:transparent] phone:[.adjust-screen_&]:[box-shadow:none] phone-landscape:[.images-tab_&]:flex-[0_1_auto] phone-landscape:[.images-tab_&]:h-[320px] phone-landscape:[.images-tab_&]:min-h-[140px] phone-landscape:[.images-tab_&]:aspect-auto phone-landscape:[.images-tab_&:has(>.image-placeholder)]:min-h-[140px]">
        {view === null && (
          <div className="image-placeholder">
            <span>{emptyText}</span>
          </div>
        )}
        {view?.kind === "video" && (
          /* A click on a clip plays or seeks: its own controls (ADR-0045). */
          <video
            key={view.picture}
            className="preview-stage__video"
            {...(phone ? { "data-swipe-ignore": "" } : {})}
            src={view.picture}
            aria-label={view.title}
            controls
            playsInline
            preload="metadata"
          />
        )}
        {view?.kind === "image" && adjusting !== null && source !== null && (
          <PositionStage
            positioning={adjusting}
            composite={view.picture}
            title={view.title}
            source={source}
          />
        )}
        {view?.kind === "image" && adjusting === null && (
          <button
            type="button"
            className="preview-stage__open phone:[.adjust-screen_.preview-stage--large>&]:absolute phone:[.adjust-screen_.preview-stage--large>&]:top-2 phone:[.adjust-screen_.preview-stage--large>&]:left-2 phone:[.adjust-screen_.preview-stage--large>&]:w-[calc(100%-2*var(--space-2))] phone:[.adjust-screen_.preview-stage--large>&]:h-[calc(100%-2*var(--space-2))] phone:[.adjust-screen_.preview-stage--large>&]:max-w-none phone:[.adjust-screen_&]:flex phone:[.adjust-screen_&]:items-center phone:[.adjust-screen_&]:justify-center phone:[.adjust-screen_&_img]:max-w-full phone:[.adjust-screen_&_img]:max-h-full phone:[.adjust-screen_&_img]:object-contain"
            style={stageBackdrop}
            title={opener.title}
            onClick={opener.onOpen}
          >
            <StagePicture
              src={view.picture}
              path={view.path}
              alt={view.title}
              positioning={positioning}
              onLoaded={setLoadedSrc}
            />
          </button>
        )}
      </div>

      <div
        className={`preview-foot ${positioning === null ? "" : "tp-foot min-h-[34px]"} phone:flex-col phone:items-stretch phone:[.adjust-screen_&]:flex-none phone-landscape:[.images-tab_&]:flex-none`}
      >
        {view !== null && (
          <>
            <span className="[.tp-foot_&]:flex-1 [.tp-foot_&]:min-w-0 flex-1 min-w-0 phone:flex-none">
              <span className="preview-meta__title phone:[.adjust-screen_&]:hidden">
                {view.title}
              </span>
              <span className="block text-2xs [font-family:ui-monospace,'Cascadia_Mono',Menlo,monospace] text-ink-soft phone:[overflow-wrap:anywhere] phone:[.adjust-screen_&]:hidden [.tp-foot_&]:overflow-hidden [.tp-foot_&]:text-ellipsis [.tp-foot_&]:whitespace-nowrap">
                {view.path}
              </span>
              {view.notes.map((note) => (
                <span
                  key={note.message}
                  className={`preview-meta__note preview-meta__note--${note.severity}`}
                >
                  {note.message}
                </span>
              ))}
              <PositionNote note={positioning?.note ?? null} />
            </span>
            <FootActions positioning={positioning} adjustScreen={adjustScreen}>
              {actions}
            </FootActions>
          </>
        )}
      </div>
    </div>
  );
}

/** Times a picture that takes another's place: the same file drawn anew, or another file. The
 * first is part of opening the page or the tab. */
function usePictureWait(src: string, path: string): () => void {
  const [shown, setShown] = useState({ src, path, redrawn: false, waiting: false });
  if (shown.src !== src) {
    setShown({ src, path, redrawn: shown.path === path, waiting: true });
  }
  useWait(shown.redrawn ? "redraw preview" : "open picture", shown.waiting ? shown.src : null);
  return () => setShown((now) => (now.waiting ? { ...now, waiting: false } : now));
}

function StagePicture({
  src,
  path,
  alt,
  positioning,
  onLoaded,
}: {
  src: string;
  path: string;
  alt: string;
  positioning: Positioning | null;
  onLoaded: (loaded: string) => void;
}) {
  const onPictureLoaded = usePictureWait(src, path);
  const [failed, setFailed] = useState<string | null>(null);
  const attempt = `${positioning?.attempt ?? 0}:${src}`;
  if (failed === attempt) {
    return (
      <span className="image-placeholder">
        {positioning?.waiting === true
          ? "This picture will appear when preparation finishes"
          : "This picture could not load"}
      </span>
    );
  }
  return (
    <img
      key={positioning?.attempt ?? 0}
      src={src}
      alt={alt}
      decoding="async"
      onLoad={() => {
        onPictureLoaded();
        onLoaded(src);
      }}
      onError={() => {
        setFailed(attempt);
        positioning?.recheck();
      }}
    />
  );
}

function FootActions({
  positioning,
  adjustScreen,
  children,
}: {
  positioning: Positioning | null;
  adjustScreen: boolean;
  children: ReactNode;
}) {
  if (positioning === null)
    return <span className="preview-actions phone:[&_.btn-like]:min-h-[40px]">{children}</span>;
  if (adjustScreen) return <PositionControls positioning={positioning} />;
  return <PositionControls positioning={positioning}>{children}</PositionControls>;
}
