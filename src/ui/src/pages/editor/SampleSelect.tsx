import { modelInfo } from "../../api/customListings";
import { preferredProof, type Sample } from "../../api/samples";
import { isCanvas } from "../../media";
import type { ListingDetail } from "../../types";
import type { EditableImage } from "./imageLayers";
import { type SampleChoice, choiceValue, missingChoice, parseChoice } from "./gallerySamples";

export interface EntrySampleProps {
  detail: ListingDetail;
  entry: EditableImage;
  /** A custom listing's samples; `null` until they load. */
  samples: Sample[] | null | undefined;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
}

/** Which sample's proof one of a custom listing's images prints, saved as it is picked. */
export function EntrySample({ detail, entry, samples, onUpdate, onFlush }: EntrySampleProps) {
  // A canvas prints no sample of its own: its layers name any proofs they show.
  if (isCanvas(entry)) return null;
  return (
    <label className="inline-flex items-center gap-2 phone:flex phone:flex-col phone:[align-items:stretch] phone:font-semibold">
      Sample
      <SampleSelect
        choice={entry.sample ?? null}
        samples={samples ?? []}
        onChoose={(choice) => {
          onUpdate({
            media: detail.media.map((m) => (m === entry ? { ...entry, sample: choice } : m)),
          });
          onFlush();
        }}
      />
    </label>
  );
}

/** Each sample that has proofs, printing its preferred one ("Frenchie · GPT Image 2"). A choice
 * that names no proof any more, or one that isn't its sample's preferred proof, stays shown,
 * disabled, saying why. */
export function SampleSelect({
  choice,
  samples,
  onChoose,
}: {
  choice: SampleChoice | null;
  samples: readonly Sample[];
  onChoose: (choice: SampleChoice) => void;
}) {
  const made = samples.filter((sample) => sample.proofs.length > 0);
  const missing = choice === null ? null : missingChoice(choice, samples);
  const value = choice === null ? "" : choiceValue(choice);
  const placeholder = choice === null ? emptyText(made.length) : missing;
  return (
    <select
      className={[
        "sample-picker max-w-[240px]",
        placeholder !== null ? "border-danger text-danger" : "",
      ].join(" ")}
      value={value}
      disabled={made.length === 0}
      onChange={(event) => {
        const picked = parseChoice(event.target.value);
        if (picked !== null) onChoose(picked);
      }}
    >
      {placeholder !== null && (
        <option value={value} disabled>
          {placeholder}
        </option>
      )}
      {made.map((sample) => {
        const proof = preferredProof(sample);
        if (proof === null) return null;
        return (
          <option key={sample.id} value={choiceValue({ id: sample.id, proof: proof.id })}>
            {`${sample.label} · ${modelInfo(proof.model).label}`}
          </option>
        );
      })}
    </select>
  );
}

function emptyText(made: number): string {
  return made === 0 ? "No sample proofs yet" : "Choose a sample";
}
