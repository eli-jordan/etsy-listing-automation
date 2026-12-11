import { type Sample, sampleFileUrl } from "../../api/samples";
import { pictureFor } from "../../media";
import type { MediaFileSummary, Overlay } from "../../types";
import { proofFile } from "./perOrder";

/** How the edit dialog and image picker show an overlay's image. */

export type OverlayImage = Overlay["image"];

/** What an overlay's image can come from: a custom listing's samples (`undefined` on a stock
 * listing), and the media library, this listing's files then the shared ones (`null` while
 * they load). */
export interface ImageSources {
  listing: string;
  /** `null` until a custom listing's samples load. */
  samples: readonly Sample[] | null | undefined;
  photo: (sample: Sample) => string | undefined;
  files: readonly MediaFileSummary[] | null;
}

/** A Polaroid added with nothing to show yet holds no source; Save waits for one. */
export function hasImage(image: OverlayImage): boolean {
  return Boolean(image.sample_photo ?? image.sample_proof ?? image.ref);
}

export interface Picture {
  url: string | null;
  label: string;
  source: string;
  /** It names a sample, proof or file that is gone. */
  broken: boolean;
}

/** How the editor shows an overlay's image: its thumbnail, label and where it comes from. */
export function overlayPicture(image: OverlayImage, sources: ImageSources): Picture {
  if (image.sample_photo) return photoPicture(image.sample_photo, sources);
  if (image.sample_proof) return proofPicture(image.sample_proof, sources);
  if (image.ref) return filePicture(image.ref, sources);
  return { url: null, label: "No image yet", source: "", broken: false };
}

const gone = (label: string): Picture => ({ url: null, label, source: "Removed", broken: true });
const loading: Picture = { url: null, label: "Loading…", source: "", broken: false };

function photoPicture(id: string, sources: ImageSources): Picture {
  if (sources.samples === null) return loading;
  const s = sources.samples?.find((x) => x.id === id);
  const file = s && sources.photo(s);
  if (!s || !file) return gone(`Sample ${id}'s photo`);
  return {
    url: sampleFileUrl(sources.listing, s.id, file, s.saved_at, "thumbnail"),
    label: `${s.label}'s photo`,
    source: "Sample photo · follows the sample",
    broken: false,
  };
}

function proofPicture(
  { id, proof }: { id: string; proof: string },
  sources: ImageSources,
): Picture {
  if (sources.samples === null) return loading;
  const s = sources.samples?.find((x) => x.id === id);
  const at = s?.proofs.findIndex((p) => p.id === proof) ?? -1;
  const made = s?.proofs[at];
  if (!s || !made) return gone(`Sample ${id}'s proof`);
  return {
    url: sampleFileUrl(sources.listing, id, proofFile(made), made.made_at, "thumbnail"),
    label: `${s.label} · Proof ${at + 1}`,
    source: "Sample proof",
    broken: false,
  };
}

function filePicture(ref: string, sources: ImageSources): Picture {
  const name = ref.split("/").pop() ?? ref;
  // A file is only known gone once the lists have loaded.
  if (sources.files !== null && !sources.files.some((f) => f.ref === ref)) return gone(name);
  return {
    url: pictureFor(ref, null, "tile", sources.listing),
    label: name,
    source: ref.startsWith("./") ? "Media library · this listing" : "Media library · shared",
    broken: false,
  };
}

/** A Polaroid's Fit until the seller picks one: a proof shows Whole, anything else Fill. */
export const defaultFit = (image: OverlayImage) => (image.sample_proof ? "whole" : "fill");

/** "Tank, Maple and Ziggy have no proofs yet." */
export function noProofsYet(labels: string[]): string {
  const last = labels.at(-1);
  const names = labels.length === 1 ? last : `${labels.slice(0, -1).join(", ")} and ${last}`;
  return `${names} ${labels.length === 1 ? "has" : "have"} no proofs yet.`;
}

const CHOICE =
  "flex w-[84px] cursor-pointer flex-col items-center gap-[2px] rounded-sm border-2 p-[3px] font-body text-2xs text-text [&_img]:size-[74px] [&_img]:rounded-[3px] [&_img]:object-cover";

/** A picture to pick, as the Mockup layer's proofs and the image picker show one. */
export function choiceClass(on: boolean): string {
  return `${CHOICE} ${on ? "border-accent bg-accent-100 font-bold" : "border-transparent bg-bg hover:bg-neutral-100"}`;
}
