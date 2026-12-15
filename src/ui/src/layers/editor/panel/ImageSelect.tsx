import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useContext } from "react";
import { client, dataOf } from "../../../api/client";
import { listStickers } from "../../../api/layerAssets";
import type { LayerContext } from "../../../api/layers";
import { EmptyState, LoadingLine } from "../../../components/ui/EmptyState";
import { ErrorText } from "../../../components/ui/ErrorText";
import { useData } from "../../../shell/query";
import { UploadPicture } from "./UploadPicture";
import { Picker } from "./Picker";
import { usePicker } from "./usePicker";
import { Pictures } from "./pictures";
import type { ValueProps } from "./ValueField";
import { stickerName } from "../layerList";
import { pictureUrl } from "../pictureUrl";
import { useAssetVersion } from "../assetVersion";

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
  const version = useAssetVersion();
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
          <img src={pictureUrl(src, data.assets, version)} alt="" className="editor-image-thumb" />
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
  const stickers = useData({ queryKey: ["stickers"], queryFn: listStickers, staleTime: Infinity });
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
        title="Stickers"
        choices={(stickers.data ?? []).map(({ src }) => ({ src, label: stickerName(src) }))}
        value={value}
        onPick={onPick}
      />
    </div>
  );
}

function PictureGroup({
  title,
  choices,
  value,
  onPick,
}: {
  title: string;
  choices: Picture[];
  value: string;
  onPick: (src: string) => void;
}) {
  const { assets } = useContext(Pictures);
  const version = useAssetVersion();
  return (
    <section>
      <h3 className="editor-picture-heading">{title}</h3>
      <div className={`editor-picture-grid${title === "Stickers" ? " editor-stickers" : ""}`}>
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
              src={pictureUrl(p.src, assets, version)}
              alt=""
              className="size-full object-contain"
              loading="lazy"
            />
          </button>
        ))}
      </div>
      {choices.length === 0 && <EmptyState>No pictures yet.</EmptyState>}
    </section>
  );
}
