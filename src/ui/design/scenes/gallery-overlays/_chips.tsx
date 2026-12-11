// The menu on a selected colour chip: add another image in that colour, or remove one (the danger
// row draws the divider). With several images in the colour, Remove lists them; the seller picks one.
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState, type ReactNode } from "react";
import { Menu } from "../../../src/components/ui/Menu";
import { CORNERS, GALLERY, NEWEST, sample, type Entry, type Mockup } from "./_data";
import { Picture } from "./_overlays";
import { EditorScreen } from "./_page";

const FOLDED = "cc1717-folded-with-hat-and-leaf";

/** The images a chip stands for, with their gallery positions. */
export function imagesFor(media: Entry[], colour: string) {
  return media.flatMap((e, i) => (e.kind === "mockup" && e.template === FOLDED && e.colour === colour ? [{ entry: e, index: i }] : []));
}

/** How the Remove list tells two images of one colour apart. */
export function describe(e: Mockup): string {
  if (e.overlays.length === 0) return "plain";
  const corner = (c: string) => CORNERS.find((x) => x.value === c)?.label.toLowerCase() ?? c;
  return e.overlays.length === 1 ? `with Polaroid · ${corner(e.overlays[0].corner)}` : `with ${e.overlays.length} Polaroids`;
}

export function ChipMenu({
  colour,
  images,
  removing,
  gotoAdd,
  gotoRemove,
  gotoPicked,
  onAdd,
  onRemove,
  onPick,
}: {
  colour: string;
  images: { entry: Mockup; index: number }[];
  /** The Remove sub-list is open. */
  removing: boolean;
  gotoAdd?: string;
  gotoRemove?: string;
  gotoPicked?: string;
  onAdd?: () => void;
  onRemove?: () => void;
  onPick?: (index: number) => void;
}) {
  return (
    <Menu className="go-chipmenu">
      <button type="button" role="menuitem" className="menu__item" data-goto={gotoAdd} onClick={onAdd}>
        <PlusIcon weight="bold" aria-hidden="true" /> {`Add another ${colour} image`}
      </button>
      <button
        type="button"
        role="menuitem"
        className="menu__item menu__item--danger"
        aria-expanded={images.length > 1 ? removing : undefined}
        data-goto={images.length > 1 ? undefined : gotoRemove}
        onClick={onRemove}
      >
        <TrashIcon aria-hidden="true" /> {images.length > 1 ? "Remove…" : "Remove"}
      </button>
      {removing && images.length > 1 && (
        <div className="go-chipmenu__list" role="group" aria-label={`Which ${colour} image to remove`}>
          <span className="go-chipmenu__ask">Which one?</span>
          {images.map(({ entry, index }) => (
            <button key={index} type="button" role="menuitem" className="menu__item go-chipmenu__img" data-goto={gotoPicked} onClick={() => onPick?.(index)}>
              <Picture entry={entry} className="go-chipmenu__thumb" />
              <span className="min-w-0 text-left">
                <span className="block text-sm">{describe(entry)}</span>
                <span className="block text-2xs text-ink-soft">Image {index + 1}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </Menu>
  );
}

const STRIP = "gallery-overlays/strip";
const added = (colour: string): Mockup => ({ kind: "mockup", template: FOLDED, colour, sample: NEWEST, overlays: [] });
/** The strip after butter's chip was clicked: mustard has two images, butter one. */
export const STRIP_MEDIA: Entry[] = [...GALLERY, added("butter")];

/** The editor with live colour chips. `menu` opens a chip's menu at load; `removing` its Remove list. */
export function ChipStrip({ menu = null, removing = false, justAdded = "butter" }: { menu?: string | null; removing?: boolean; justAdded?: string | null }) {
  const [media, setMedia] = useState<Entry[]>(STRIP_MEDIA);
  const [open, setOpen] = useState<string | null>(menu);
  const [listing, setListing] = useState(removing);
  const [status, setStatus] = useState<{ text: ReactNode; index: number } | null>(() => {
    if (justAdded === null) return null;
    const index = STRIP_MEDIA.length - 1;
    return { text: addedText(justAdded, index), index };
  });
  const on = [...new Set(media.flatMap((e) => (e.kind === "mockup" && e.template === FOLDED ? [e.colour] : [])))];
  const add = (colour: string) => {
    const index = media.length;
    setMedia([...media, added(colour)]);
    setStatus({ text: addedText(colour, index), index });
    setOpen(null);
  };
  const drop = (index: number) => {
    const e = media[index] as Mockup;
    setMedia(media.filter((_, i) => i !== index));
    setStatus({ text: `Removed image ${index + 1}, ${e.colour} · ${describe(e)}.`, index: -1 });
    setOpen(null);
  };
  const click = (colour: string) => {
    if (!on.includes(colour)) return add(colour);
    setListing(false);
    setOpen(open === colour ? null : colour);
  };
  const images = open ? imagesFor(media, open) : [];
  const selected = status && status.index >= 0 ? status.index : null;
  return (
    <EditorScreen
      media={media}
      preview={media[selected ?? 0]}
      selected={selected}
      locatorOn={on}
      onToggleColour={click}
      locator={{
        menuFor: open,
        chipGoto: (c) => (c === "butter" ? "gallery-overlays/chip-menu" : c === "mustard" ? "gallery-overlays/chip-remove" : undefined),
        menu: open && (
          <ChipMenu
            colour={open}
            images={images}
            removing={listing}
            gotoAdd={STRIP}
            gotoRemove={STRIP}
            gotoPicked={STRIP}
            onAdd={() => add(open)}
            onRemove={() => (images.length > 1 ? setListing(!listing) : drop(images[0].index))}
            onPick={drop}
          />
        ),
      }}
      reelNote={
        status && (
          <p className="text-xs text-ink-soft m-0 mb-2" role="status">
            {status.text}
          </p>
        )
      }
    />
  );
}

function addedText(colour: string, index: number) {
  return `Added ${FOLDED} · ${colour} as image ${index + 1}: it prints the newest proof, ${sample(NEWEST.id)?.label} · proof ${NEWEST.proof}, with no overlays. Edit to change either.`;
}
