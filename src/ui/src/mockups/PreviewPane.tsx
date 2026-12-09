import { type ReactNode, useState } from "react";
import { PositionControls, PositionNote } from "../pages/editor/positions/PositionControls";
import { PositionStage } from "../pages/editor/positions/PositionStage";
import type { LiveSource } from "../pages/editor/positions/useLiveScene";
import type { Positioning } from "../pages/editor/positions/usePositioning";
import type { FocusView } from "../pages/editor/focus";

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
  positioning,
  source,
  opener,
  emptyText,
  phone,
  adjustScreen,
  actions,
}: {
  view: PaneView | null;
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
  const adjusting = positioning?.on === true ? positioning : null;
  return (
    <div className="preview-pane">
      <div className="preview-stage preview-stage--large">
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
            className="preview-stage__open"
            title={opener.title}
            onClick={opener.onOpen}
          >
            <StagePicture src={view.picture} alt={view.title} positioning={positioning} />
          </button>
        )}
      </div>

      <div className={positioning === null ? "preview-foot" : "preview-foot tp-foot min-h-[34px]"}>
        {view !== null && (
          <>
            <span className="[.tp-foot_&]:flex-1 [.tp-foot_&]:min-w-0 flex-1 min-w-0 phone:flex-none">
              <span className="preview-meta__title">{view.title}</span>
              <span className="preview-meta__path [.tp-foot_&]:overflow-hidden [.tp-foot_&]:text-ellipsis [.tp-foot_&]:whitespace-nowrap">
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

function StagePicture({
  src,
  alt,
  positioning,
}: {
  src: string;
  alt: string;
  positioning: Positioning | null;
}) {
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
      key={attempt}
      src={src}
      alt={alt}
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
  if (positioning === null) return <span className="preview-actions">{children}</span>;
  if (adjustScreen) return <PositionControls positioning={positioning} />;
  return <PositionControls positioning={positioning}>{children}</PositionControls>;
}
