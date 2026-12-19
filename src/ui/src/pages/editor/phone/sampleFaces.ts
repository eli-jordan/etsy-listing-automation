import { type Sample, sampleFileUrl } from "../../../api/samples";
import type { ListingDetail, MediaEntry } from "../../../types";

/** How a phone shows a sample: its name, what the label says after it in brackets (a pet's
 * breed), and its photo, the photo question's answer, if it has one. */
export interface SampleFace {
  id: string;
  name: string;
  subtitle: string | null;
  photo: string | null;
}

export function sampleFace(detail: ListingDetail, sample: Sample): SampleFace {
  const label = sample.label.trim();
  const open = label.lastIndexOf(" (");
  const bracketed = label.endsWith(")") && open > 0;
  const question = detail.custom?.questions.find((q) => q.type === "photo");
  const answer = question === undefined ? undefined : sample.answers[question.id];
  return {
    id: sample.id,
    name: bracketed ? label.slice(0, open) : label,
    subtitle: bracketed ? label.slice(open + 2, -1) : null,
    photo: answer
      ? sampleFileUrl(detail.name, sample.id, answer, sample.saved_at, "thumbnail")
      : null,
  };
}

/** The sample a custom listing's image prints, as its row shows it. */
export function printedSample(
  detail: ListingDetail,
  samples: readonly Sample[] | null | undefined,
  entry: MediaEntry,
): SampleFace | null {
  if (detail.kind !== "custom" || typeof entry !== "object" || !("sample" in entry)) return null;
  const sample = samples?.find((s) => s.id === entry.sample?.id);
  return sample === undefined ? null : sampleFace(detail, sample);
}
