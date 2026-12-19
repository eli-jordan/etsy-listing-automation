import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PawPrintIcon } from "@phosphor-icons/react/dist/csr/PawPrint";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { useState } from "react";
import { modelInfo } from "../../../api/customListings";
import { preferredProof, proofUrl, type Sample, type SampleProof } from "../../../api/samples";
import { ErrorText } from "../../../components/ui/ErrorText";
import { errorMessage } from "../../../errors";
import type { ListingSave } from "../../../hooks/listingAutosave";
import type { ListingDetail, TemplateMediaEntry } from "../../../types";
import { missingChoice, preferredChoice, withSample } from "../gallerySamples";
import { SaveMeta } from "../saveMeta";
import { Card } from "./ImagePage";
import { sampleFace } from "./sampleFaces";

/**
 * The image page's Sample card on a custom listing (interactions.md, *Image page*, card 2): the
 * made-up orders with their proofs, the one this image prints marked. It is the desktop's sample
 * choice (`SampleSelect`): an image prints its sample's preferred proof, so tapping another proof
 * makes that one preferred, which the server applies to every image of the sample, as the
 * Customisation section's Preferred does. The samples are a sideways row of cards, each with its
 * photo (else its first proof), name, the breed its label gives, and its proofs.
 */
export function SampleCard({
  detail,
  entry,
  samples,
  save,
  onUpdate,
  onFlush,
  onPrefer,
}: {
  detail: ListingDetail;
  entry: TemplateMediaEntry;
  /** The listing's samples; `null` until they load. */
  samples: readonly Sample[] | null;
  /** Where the listing's own saves stand, which carry the choice. */
  save: ListingSave | undefined;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
  /** Settles the listing's edits, then makes `proof` the sample's preferred proof. */
  onPrefer: (sample: string, proof: string) => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = entry.sample ?? null;
  const made = (samples ?? []).filter((sample) => sample.proofs.length > 0);
  const missing = chosen === null ? null : missingChoice(chosen, samples ?? []);
  const shown = made.find((sample) => sample.id === chosen?.id);

  function choose(sample: Sample) {
    const choice = preferredChoice(sample);
    if (choice === null || (choice.id === chosen?.id && choice.proof === chosen.proof)) return;
    onUpdate(withSample(detail, entry, choice));
    onFlush();
  }

  async function pick(sample: Sample, proof: SampleProof) {
    choose(sample);
    if (preferredProof(sample)?.id === proof.id) return;
    setError(null);
    setBusy(true);
    try {
      await onPrefer(sample.id, proof.id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Sample" {...(shown === undefined ? {} : { aside: shown.label })}>
      {(save?.kind === "save-failed" || save?.kind === "unsaved") && (
        <SaveMeta save={save} name={detail.name} phone />
      )}
      {samples !== null && made.length === 0 ? (
        <p className="hint m-0">No sample proofs yet. Make them in the Customisation section.</p>
      ) : (
        <p className="hint m-0">
          The made-up order this image shows. Tap one, or another of its proofs to make it the one
          every image of that sample prints.
        </p>
      )}
      {missing !== null && <ErrorText>{missing}</ErrorText>}
      <div
        role="radiogroup"
        aria-label="Sample this image prints"
        className="-mx-[14px] flex snap-x snap-mandatory scroll-px-[14px] gap-2 overflow-x-auto px-[14px] pb-1"
      >
        {made.map((sample) => {
          const on = sample.id === chosen?.id;
          const preferred = preferredProof(sample)?.id;
          const face = sampleFace(detail, sample);
          const first = sample.proofs[0];
          const photo =
            face.photo ??
            (first === undefined ? null : proofUrl(detail.name, sample, first, "thumbnail"));
          return (
            <div
              key={sample.id}
              className={[
                "flex flex-none snap-start flex-col gap-2 rounded-[18px] border-2 p-2",
                on ? "border-accent bg-accent-100" : "border-divider",
              ].join(" ")}
            >
              <button
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={sample.label}
                disabled={busy}
                className="flex min-h-[44px] items-center gap-2 p-0 text-left [border:none] [background:none]"
                onClick={() => choose(sample)}
              >
                <span className="grid size-[40px] flex-none place-items-center overflow-hidden rounded-pill bg-neutral-100 text-ink-faint">
                  {photo === null ? (
                    <PawPrintIcon aria-hidden="true" />
                  ) : (
                    <img src={photo} alt="" loading="lazy" className="size-full object-cover" />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col font-body">
                  <span className="truncate font-semibold text-text">{face.name}</span>
                  {face.subtitle !== null && (
                    <span className="truncate text-sm text-ink-soft">{face.subtitle}</span>
                  )}
                </span>
                {on && (
                  <CheckIcon aria-hidden="true" className="flex-none self-start text-accent" />
                )}
              </button>
              <div className="flex gap-2">
                {sample.proofs.map((proof, index) => (
                  <button
                    key={proof.id}
                    type="button"
                    aria-label={`${sample.label}, proof ${index + 1} · ${modelInfo(proof.model).label}${proof.id === preferred ? " (preferred)" : ""}`}
                    aria-pressed={on && chosen?.proof === proof.id}
                    disabled={busy}
                    className={[
                      "relative size-[64px] flex-none overflow-hidden rounded-[12px] border-2 bg-bg p-0",
                      on && chosen?.proof === proof.id ? "border-accent" : "border-divider",
                    ].join(" ")}
                    onClick={() => void pick(sample, proof)}
                  >
                    <img
                      src={proofUrl(detail.name, sample, proof, "thumbnail")}
                      alt=""
                      loading="lazy"
                      className="size-full object-contain"
                    />
                    {proof.id === preferred && (
                      <StarIcon
                        aria-hidden="true"
                        weight="fill"
                        className="absolute top-[3px] right-[3px] size-[12px] text-accent"
                      />
                    )}
                  </button>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {error !== null && <ErrorText>{error}</ErrorText>}
    </Card>
  );
}
