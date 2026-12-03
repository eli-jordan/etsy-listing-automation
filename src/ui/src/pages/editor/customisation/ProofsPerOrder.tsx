import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useEffect, useState } from "react";
import {
  type CustomListing,
  listProofModels,
  modelInfo,
  type ProofModel,
} from "../../../api/customListings";

/** interactions, *Outputs*: at least one proof, and four is the most. */
export const MAX_PROOFS = 4;

type Proof = NonNullable<CustomListing["proofs"]>[number];

const dollars = (n: number) => `$${n.toFixed(2)}`;

/** One row per proof: its model, why you'd pick it, its cost and a bin; **Add proof**
 * underneath. The same model may appear twice. */
export function ProofsPerOrder({
  proofs,
  onChange,
}: {
  proofs: Proof[];
  onChange: (next: Proof[]) => void;
}) {
  const { models, failed } = useProofModels();
  const known = (id: string) => models.find((m) => m.id === id);
  const perOrder = proofs.reduce((sum, p) => sum + (known(p.model)?.cost ?? 0), 0);

  function add() {
    const unused = models.find((m) => !proofs.some((p) => p.model === m.id)) ?? models[0];
    if (unused !== undefined) onChange([...proofs, { model: unused.id }]);
  }

  return (
    <div className="ls-proofs">
      <ul className="ls-slots">
        {proofs.map((proof, i) => {
          const model = known(proof.model);
          return (
            <li key={i} className="ls-slot">
              <select
                className="input ls-slot__model"
                value={proof.model}
                aria-label={`Model for proof ${i + 1}`}
                onChange={(e) =>
                  onChange(proofs.map((p, j) => (j === i ? { model: e.target.value } : p)))
                }
              >
                {model === undefined && (
                  <option value={proof.model}>{modelInfo(proof.model).label}</option>
                )}
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
              <span className="le-help ls-slot__why">{model?.why}</span>
              <span className="ls-slot__cost">
                {model?.cost == null ? "" : dollars(model.cost)}
              </span>
              <button
                type="button"
                className="ls-slot__del"
                aria-label={`Remove proof ${i + 1}`}
                title={
                  proofs.length === 1 ? "Every order needs at least one proof" : "Remove this proof"
                }
                disabled={proofs.length === 1}
                onClick={() => onChange(proofs.filter((_, j) => j !== i))}
              >
                <TrashIcon aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {failed !== null && (
        <p className="le-error" role="alert">
          {`The models couldn't be loaded, so costs and Add proof wait: ${failed}`}
        </p>
      )}
      <div className="ls-proofs__foot">
        <button
          type="button"
          className="le-link"
          disabled={proofs.length >= MAX_PROOFS || models.length === 0}
          onClick={add}
        >
          <PlusIcon weight="bold" aria-hidden="true" /> Add proof
        </button>
        <span className="le-help">
          {proofs.length} {proofs.length === 1 ? "proof" : "proofs"} to pick from · about{" "}
          {dollars(perOrder)} per order
        </span>
      </div>
    </div>
  );
}

function useProofModels(): { models: ProofModel[]; failed: string | null } {
  const [models, setModels] = useState<ProofModel[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    listProofModels().then(
      (loaded) => current && setModels(loaded),
      (e: unknown) => current && setFailed(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      current = false;
    };
  }, []);
  return { models, failed };
}
