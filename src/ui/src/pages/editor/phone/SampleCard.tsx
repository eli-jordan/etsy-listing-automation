import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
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

/**
 * The image page's Sample card on a custom listing (interactions.md, *Image page*, card 2): the
 * made-up orders with their proofs, the one this image prints marked. It is the desktop's sample
 * choice (`SampleSelect`): an image prints its sample's preferred proof, so tapping another proof
 * makes that one preferred, which the server applies to every image of the sample, as the
 * Customisation section's Preferred does.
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
      <div role="radiogroup" aria-label="Sample this image prints" className="flex flex-col gap-2">
        {made.map((sample) => {
          const on = sample.id === chosen?.id;
          const preferred = preferredProof(sample)?.id;
          return (
            <div
              key={sample.id}
              className={[
                "flex items-center gap-2 rounded-md border-2 p-2",
                on ? "border-accent" : "border-divider",
              ].join(" ")}
            >
              <button
                type="button"
                role="radio"
                aria-checked={on}
                disabled={busy}
                className="btn btn-ghost min-h-[44px] min-w-0 flex-1 justify-start"
                onClick={() => choose(sample)}
              >
                <span className="truncate">{sample.label}</span>
                {on && <CheckIcon aria-hidden="true" className="flex-none text-accent" />}
              </button>
              {sample.proofs.map((proof, index) => (
                <button
                  key={proof.id}
                  type="button"
                  aria-label={`${sample.label}, proof ${index + 1} · ${modelInfo(proof.model).label}${proof.id === preferred ? " (preferred)" : ""}`}
                  aria-pressed={on && chosen?.proof === proof.id}
                  disabled={busy}
                  className={[
                    "relative size-[52px] flex-none overflow-hidden rounded-sm border-2 bg-neutral-100 p-0",
                    on && chosen?.proof === proof.id ? "border-accent" : "border-transparent",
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
                      className="absolute top-[2px] right-[2px] size-[12px] text-accent"
                    />
                  )}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {error !== null && <ErrorText>{error}</ErrorText>}
    </Card>
  );
}
