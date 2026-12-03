import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { modelInfo } from "../../api/customListings";
import { type Sample, sampleFileUrl } from "../../api/samples";
import { pickedProof, proofFile, type SamplePick } from "./perOrder";

/**
 * The row under the Variants stage of a listing that designs per order: a chip per sample
 * picks the one the stage prints, a small switch the model whose proof it shows, and **Add
 * sample** goes to the Customisation tab's form.
 */
export function PreviewWith({
  listing,
  samples,
  pick,
  onPick,
  onAdd,
}: {
  listing: string;
  samples: readonly Sample[];
  pick: SamplePick;
  onPick: (pick: SamplePick) => void;
  onAdd: () => void;
}) {
  const picked = pickedProof(samples, pick);
  const models = picked?.sample.proofs.map((p) => p.model) ?? [];
  return (
    <div className="preview-with">
      <div className="preview-with__head">
        <span className="preview-with__title">Preview with</span>
        {picked !== null && models.length > 1 && (
          <div
            className="design-source__seg design-source__seg--sm"
            role="radiogroup"
            aria-label="Proof"
          >
            {models.map((model) => {
              const on = model === picked.proof?.model;
              return (
                <button
                  key={model}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  className={
                    on ? "design-source__opt design-source__opt--on" : "design-source__opt"
                  }
                  onClick={() => onPick({ sample: picked.sample.id, model })}
                >
                  {modelInfo(model).label}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="preview-with__row">
        <div className="preview-with__samples" role="radiogroup" aria-label="Sample">
          {samples.map((sample) => {
            const on = sample.id === picked?.sample.id;
            const proof = sample.proofs.find((p) => p.model === pick.model) ?? sample.proofs[0];
            return (
              <button
                key={sample.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={sample.label}
                title={proof === undefined ? `${sample.label}: no proofs yet` : sample.label}
                className={
                  on ? "preview-with__sample preview-with__sample--on" : "preview-with__sample"
                }
                onClick={() => onPick({ sample: sample.id, model: pick.model })}
              >
                <span className="preview-with__img">
                  {proof !== undefined && (
                    <img
                      src={sampleFileUrl(
                        listing,
                        sample.id,
                        proofFile(proof),
                        proof.made_at,
                        "thumbnail",
                      )}
                      alt=""
                    />
                  )}
                </span>
                <span className="preview-with__label">{sample.label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="preview-with__sample preview-with__sample--add"
          onClick={onAdd}
        >
          <span className="preview-with__img">
            <PlusIcon size={20} aria-hidden="true" />
          </span>
          <span className="preview-with__label">Add sample</span>
        </button>
      </div>
      <p className="preview-with__note">
        {samples.length === 0
          ? "A sample is a pretend order: a photo and the buyer’s answers, made into proofs on the Customisation tab. The preview prints one once you have it."
          : "Only this preview changes. Buyers see your listing photos; each order prints its own design."}
      </p>
    </div>
  );
}
