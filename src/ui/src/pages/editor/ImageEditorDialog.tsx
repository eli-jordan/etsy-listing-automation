import { type ReactNode, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { listingScenePreviewUrl } from "../../api/listings";
import { LayeredImage } from "../../components/LayeredImage";
import { Alert } from "../../components/ui/Alert";
import { usePicture, usePictureLoader } from "../../layers/editor/assets";
import type { Insets } from "../../layers/editor/Canvas";
import { EditorDialog } from "../../layers/editor/EditorDialog";
import { EditorWorkspace } from "../../layers/editor/EditorWorkspace";
import type { LayerEditor } from "../../layers/editor/store";
import { mediaLabel } from "../../media";
import type { ListingDetail } from "../../types";
import { useEntryLayers } from "./entryLayers";
import {
  type EditedImage,
  type KeptEdits,
  isMockup,
  layeredPicture,
  type LoadedLayers,
  useImageEditor,
  useImageLayers,
  useLayerContext,
  useMockup,
} from "./imageLayers";
import { EntrySample, type EntrySampleProps } from "./SampleSelect";

const INSETS: Insets = { left: 112, right: 384, top: 64, bottom: 136 };

interface Props extends Omit<EntrySampleProps & EditedImage, "entry" | "onEditor"> {
  entryId: string;
  galleryConflict?: ReactNode;
  onSwitch: (entry: string) => void;
  onClose: () => void;
}

/**
 * The image editor (interactions.md, *Opening the editors*; spec, *What the image editor can
 * do*): a wide dialog over the listing page for one gallery mockup. The top bar names the
 * listing and the image, says how saves stand, and chooses what a custom listing's mockup
 * prints; the strip at the left switches image; the canvas edits the layers.
 */
export function ImageEditorDialog(props: Props) {
  const { detail, entryId, onClose } = props;
  const entry = useMockup(detail, entryId, onClose);
  const [editor, setEditor] = useState<LayerEditor | null>(null);
  const [kept] = useState<KeptEdits>(() => ({ clipboard: { layers: [] }, histories: new Map() }));
  if (entry === undefined) return null;

  return (
    <EditorDialog
      title={detail.etsy.title || detail.name}
      label="Image editor"
      meta={[detail.name, entry.template, entry.colour].filter(Boolean).join(" · ")}
      aside={<PrintedSample {...props} entry={entry} />}
      editor={editor}
      onClose={onClose}
    >
      <EditorArea key={entry.id} {...props} entry={entry} onEditor={setEditor} kept={kept} />
      <ImageStrip detail={detail} current={entry.id} onSwitch={props.onSwitch} />
      {props.galleryConflict && <OverCanvas>{props.galleryConflict}</OverCanvas>}
    </EditorDialog>
  );
}

/** The gallery's mockups down the left; picking one replaces the URL (no new history entry). */
function ImageStrip({
  detail,
  current,
  onSwitch,
}: {
  detail: ListingDetail;
  current: string;
  onSwitch: (entry: string) => void;
}) {
  const layers = useEntryLayers(detail.name, detail.media);
  return (
    <nav className="editor-filmstrip" aria-label="Images">
      {detail.media.filter(isMockup).map((mockup) => {
        const position = detail.media.indexOf(mockup) + 1;
        const here = mockup.id === current;
        return (
          <button
            key={mockup.id}
            type="button"
            className="editor-frame"
            aria-label={mediaLabel(mockup)}
            aria-current={here ? "page" : undefined}
            onClick={() => !here && onSwitch(mockup.id)}
          >
            <LayeredImage
              className="size-full object-cover"
              src={layeredPicture(detail, mockup, layers[mockup.id]?.version)}
              draggable={false}
            />
            <span className="editor-frame-number">{position}</span>
            {(layers[mockup.id]?.count ?? 0) > 0 && (
              <span className="editor-frame-count" title={`${layers[mockup.id]?.count} layers`}>
                {layers[mockup.id]?.count}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/** The canvas for one image, once its layer file, context and the components have loaded. */
function EditorArea(image: EditedImage & { kept: KeptEdits }) {
  const { failure, loaded } = useImageLayers(image.detail, image.entry.id);
  if (failure) return <p className="app__status p-6">{failure}</p>;
  return loaded && <LoadedEditor {...image} {...loaded} />;
}

function LoadedEditor(image: EditedImage & LoadedLayers & { kept: KeptEdits }) {
  const { detail, entry, context, components } = image;
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { editor, state } = useImageEditor(image, params.get("selected"), image.kept);
  // The scene and the context follow what the saved listing prints (its sample).
  const saved = (detail.modified_at ?? "").replace(/\D/g, "");
  const background = listingScenePreviewUrl(
    detail.name,
    entry.template,
    entry.colour ?? null,
    [detail.design_content_hash, saved].filter(Boolean).join("."),
    "full",
    entry.id,
  );
  const load = usePictureLoader(context.assets);
  // Layer coordinates are the full-size scene's pixels.
  const { loaded: scene, failed, retry } = usePicture(background, load);

  const editComponent = async (id: string, copy: string) => {
    const { written } = await editor.flush();
    if (!written || editor.snapshot().status.kind === "conflict") return;
    const query = new URLSearchParams({ from: `${detail.name}/${entry.id}`, selected: copy });
    navigate(`/graphic-components/${encodeURIComponent(id)}?${query.toString()}`);
  };

  return (
    <>
      {scene && (
        <EditorWorkspace
          editor={editor}
          components={components}
          context={{ ...context.context, fields: state.fields }}
          background={scene.src}
          title={detail.etsy.title || detail.name}
          size={{ width: scene.drawable.width, height: scene.drawable.height }}
          assets={context.assets}
          load={load}
          insets={INSETS}
          frameKey={entry.id}
          onEditComponent={(id, copy) => void editComponent(id, copy)}
        />
      )}
      {failed && (
        <OverCanvas>
          <Alert tone="danger">
            Couldn’t load the mockup photo.
            <button type="button" className="btn btn-secondary ml-auto shrink-0" onClick={retry}>
              Try again
            </button>
          </Alert>
        </OverCanvas>
      )}
    </>
  );
}

function OverCanvas({ children }: { children: ReactNode }) {
  return (
    <div className="absolute top-4 right-[384px] left-[108px] z-20 mx-auto max-w-[640px]">
      {children}
    </div>
  );
}

/** The top bar's mockup settings: the shirt colour, and on a custom listing which sample's
 * proof the mockup prints (spec, *What the image editor can do*). */
function PrintedSample(props: EntrySampleProps) {
  const { detail, entry } = props;
  const context = useLayerContext(detail, entry.id);
  const hex = context.data?.context.image?.colourHex;
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-soft">
      <ColourDot colour={entry.colour ?? null} hex={hex} />
      {detail.kind === "custom" ? <EntrySample {...props} /> : "Prints the listing design"}
    </span>
  );
}

function ColourDot({ colour, hex }: { colour: string | null; hex: string | undefined }) {
  if (colour === null) return null;
  return (
    <span
      className="inline-block size-[18px] rounded-full border border-divider"
      style={{ background: hex ?? `var(--shirt-${colour}, var(--color-neutral-300))` }}
      title={colour}
    />
  );
}
