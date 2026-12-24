import { type ReactNode, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { LayeredImage } from "../../components/LayeredImage";
import { Alert } from "../../components/ui/Alert";
import { usePicture, usePictureLoader } from "../../layers/editor/assets";
import type { Insets } from "../../layers/editor/Canvas";
import { EditorDialog } from "../../layers/editor/EditorDialog";
import { EditorWorkspace } from "../../layers/editor/EditorWorkspace";
import { Clipboard, type LayerEditor } from "../../layers/editor/store";
import { galleryPicture, isCanvas, mediaLabel } from "../../media";
import type { ListingDetail } from "../../types";
import { rememberPreviewImage } from "../components/usePreviewImage";
import { isEditable, useLayerCounts } from "./entryLayers";
import { type EditedImage, type KeptEdits, useImageEditor, useEditableImage } from "./imageLayers";
import { type LoadedLayers, useImageLayers, useLayerContext } from "./imageReads";
import { EntrySample, type EntrySampleProps } from "./SampleSelect";
import { keptSearch } from "./wayBack";
import { usePageUsable } from "../../telemetry/usable";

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
  const entry = useEditableImage(detail, entryId, onClose);
  const [editor, setEditor] = useState<LayerEditor | null>(null);
  const [kept] = useState<KeptEdits>(() => ({ clipboard: new Clipboard(), histories: new Map() }));
  const id = entry?.id;
  useEffect(() => {
    if (id) rememberPreviewImage(detail.name, id);
  }, [detail.name, id]);
  if (entry === undefined) return null;

  return (
    <EditorDialog
      title={detail.etsy.title || detail.name}
      label="Image editor"
      meta={[detail.name, mediaLabel(entry)].join(" · ")}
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
  const layers = useLayerCounts(detail.name, detail.media);
  return (
    <nav className="editor-filmstrip" aria-label="Images">
      {detail.media.filter(isEditable).map((mockup) => {
        const position = detail.media.indexOf(mockup) + 1;
        const here = mockup.id === current;
        const count = layers[mockup.id] ?? 0;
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
              src={galleryPicture(detail, mockup, { size: "tile" })}
              decoding="async"
              draggable={false}
            />
            <span className="editor-frame-number">{position}</span>
            {count > 0 && (
              <span className="editor-frame-count" title={`${count} layers`}>
                {count}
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
  const known = sceneSize(context.context.image);
  // Bare: the canvas draws the layers.
  const background = galleryPicture(detail, entry, {
    size: known ? "editor" : "full",
    layers: false,
  });
  const load = usePictureLoader(detail.name);
  const { loaded: scene, failed, retry } = usePicture(background, load);
  usePageUsable(Boolean(scene));

  const editComponent = async (id: string, copy: string) => {
    const { written } = await editor.flush();
    if (!written || editor.snapshot().status.kind === "conflict") return;
    const query = new URLSearchParams(keptSearch(params.toString()));
    query.set("from", `${detail.name}/${entry.id}`);
    query.set("selected", copy);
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
          size={known ?? { width: scene.drawable.width, height: scene.drawable.height }}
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

/** Layer coordinates are the full-size scene's pixels: the context's size of it, so the canvas
 * can draw a smaller copy, or none, when the full-size picture is the only way to learn it. */
function sceneSize(image: { width?: number; height?: number } | undefined) {
  const { width, height } = image ?? {};
  return width && height ? { width, height } : null;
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
  // A canvas shows no shirt and prints no proof: its layers draw everything.
  if (isCanvas(entry)) return <span className="text-sm text-ink-soft">Blank canvas</span>;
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
