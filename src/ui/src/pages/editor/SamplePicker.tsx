import { modelInfo } from "../../api/customListings";
import type { Sample } from "../../api/samples";
import {
  type SampleChoice,
  choiceValue,
  missingChoice,
  parseChoice,
  proofLabel,
} from "./gallerySamples";

/**
 * Which sample's proof one of a custom listing's mockups prints: every proof of every sample,
 * grouped by sample. A choice that names no proof any more stays shown, disabled, saying why.
 */
export function SamplePicker({
  choice,
  samples,
  scene,
  className,
  onChoose,
}: {
  choice: SampleChoice | null;
  samples: readonly Sample[];
  /** The mockup's label, for the picker's accessible name. */
  scene: string;
  className?: string;
  onChoose: (choice: SampleChoice) => void;
}) {
  const made = samples.filter((sample) => sample.proofs.length > 0);
  const missing = choice === null ? null : missingChoice(choice, samples);
  const value = choice === null ? "" : choiceValue(choice);
  const placeholder = choice === null ? emptyText(made.length) : missing;
  return (
    <select
      className={[
        "sample-picker",
        placeholder !== null ? "border-danger text-danger" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      aria-label={`Sample printed on ${scene}`}
      value={value}
      disabled={made.length === 0}
      draggable={false}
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
      {made.map((sample) => (
        <optgroup key={sample.id} label={sample.label}>
          {sample.proofs.map((proof, index) => (
            <option key={proof.id} value={choiceValue({ id: sample.id, proof: proof.id })}>
              {`${sample.label} · ${proofLabel(index, modelInfo(proof.model).label)}`}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function emptyText(made: number): string {
  return made === 0 ? "No sample proofs yet" : "Choose a sample";
}
