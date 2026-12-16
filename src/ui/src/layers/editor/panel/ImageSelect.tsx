import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useContext } from "react";
import { client, dataOf } from "../../../api/client";
import type { LayerContext } from "../../../api/layers";
import { EmptyState, LoadingLine } from "../../../components/ui/EmptyState";
import { ErrorText } from "../../../components/ui/ErrorText";
import { useData } from "../../../shell/query";
import { UploadPicture } from "./UploadPicture";
import { markPale } from "./pale";
import { Picker } from "./Picker";
import { usePicker } from "./usePicker";
import { Pictures, useThumbnailUrl } from "./pictures";
import type { ValueProps } from "./ValueField";
import { stickerName } from "../layerList";

interface Picture {
  src: string;
  label: string;
}

function listingPictures({ context }: LayerContext): Picture[] {
  const listing = context.listing;
  const photos =
    listing?.samples?.flatMap((sample) => [
      ...(listing.questions ?? [])
        .filter((q) => q.type === "photo")
        .flatMap((q) => {
          const src = sample.answers[q.id];
          return typeof src === "string" && src
            ? [{ src, label: `${sample.label} · ${q.label}` }]
            : [];
        }),
      ...Object.entries(sample.proofs).map(([id, src]) => ({
        src,
        label: `${sample.label} · proof ${id}`,
      })),
    ]) ?? [];
  if (listing?.design) photos.push({ src: listing.design, label: "Listing design" });
  return photos;
}

function pictureName(src: string, choices: Picture[]): string {
  return (
    choices.find((p) => p.src === src)?.label ??
    (stickerName(src) || (src.split("/").pop() ?? "Choose a picture"))
  );
}

export function ImageSelect({ label, value, onChange }: ValueProps) {
  const data = useContext(Pictures);
  const thumbnailUrl = useThumbnailUrl();
  const { root, anchor, position, close, toggle } = usePicker(472, 300);
  const src = String(value ?? "");
  const choices = data.restricted ? [] : listingPictures(data);
  const name = src ? pictureName(src, choices) : "Choose a picture";
  return (
    <span ref={root} className="block min-w-0">
      <button
        ref={anchor}
        type="button"
        className="editor-image-select"
        aria-label={`${label}: ${name}`}
        aria-haspopup="dialog"
        aria-expanded={position !== null}
        onClick={toggle}
      >
        {src && (
          <img src={thumbnailUrl(src)} alt="" className="editor-image-thumb" onLoad={markPale} />
        )}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <CaretDownIcon aria-hidden="true" />
      </button>
      {position && (
        <Picker label="Choose picture" style={position} onClose={close}>
          <ImageChoices
            onPick={(next) => {
              onChange(next);
              close();
            }}
            value={src}
          />
        </Picker>
      )}
    </span>
  );
}

export function ImageChoices({
  onPick,
  value = "",
  stickersOnly = false,
}: {
  onPick: (src: string) => void;
  value?: string;
  stickersOnly?: boolean;
}) {
  const data = useContext(Pictures);
  const common = useData({
    queryKey: ["common-media"],
    queryFn: () => dataOf(client.GET("/api/common-media")),
    enabled: !stickersOnly,
  });
  const stickers = useData({
    queryKey: ["stickers"],
    queryFn: () => dataOf(client.GET("/api/stickers")),
  });
  const [mine, bundled] = [true, false].map((uploaded) =>
    (stickers.data ?? []).filter((sticker) => sticker.uploaded === uploaded),
  );
  return (
    <div className="editor-picture-groups">
      {!stickersOnly && (
        <>
          {!data.restricted && (
            <PictureGroup
              title="This listing"
              choices={listingPictures(data)}
              value={value}
              onPick={onPick}
            />
          )}
          <PictureGroup
            title="Common media"
            choices={(common.data ?? [])
              .filter((p) => p.kind === "image")
              .map((p) => ({ src: p.ref, label: p.name }))}
            value={value}
            onPick={onPick}
          />
          {common.error && <ErrorText>{common.error.message}</ErrorText>}
          <UploadPicture onPick={onPick} />
        </>
      )}
      {stickers.isPending && <LoadingLine>Loading stickers…</LoadingLine>}
      {stickers.error && <ErrorText>{stickers.error.message}</ErrorText>}
      <PictureGroup
        title="My stickers"
        choices={mine ?? []}
        empty="Upload an SVG or PNG to use it on any image."
        stickers
        value={value}
        onPick={onPick}
      />
      <UploadPicture to="stickers" onPick={onPick} />
      <PictureGroup
        title="Stickers"
        choices={(bundled ?? []).map(({ src }) => ({ src, label: stickerName(src) }))}
        stickers
        value={value}
        onPick={onPick}
      />
    </div>
  );
}

function PictureGroup({
  title,
  choices,
  empty = "No pictures yet.",
  stickers = false,
  value,
  onPick,
}: {
  title: string;
  choices: Picture[];
  empty?: string;
  stickers?: boolean;
  value: string;
  onPick: (src: string) => void;
}) {
  const thumbnailUrl = useThumbnailUrl();
  return (
    <section>
      <h3 className="editor-picture-heading">{title}</h3>
      <div className={`editor-picture-grid${stickers ? " editor-stickers" : ""}`}>
        {choices.map((p) => (
          <button
            key={`${p.src}/${p.label}`}
            type="button"
            className="editor-picture"
            title={p.label}
            aria-label={p.label}
            aria-pressed={p.src === value}
            onClick={() => onPick(p.src)}
          >
            <img
              src={thumbnailUrl(p.src)}
              alt=""
              className="size-full object-contain"
              loading="lazy"
              onLoad={markPale}
            />
          </button>
        ))}
      </div>
      {choices.length === 0 && <EmptyState>{empty}</EmptyState>}
    </section>
  );
}
