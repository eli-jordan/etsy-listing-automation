import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import {
  type CustomListing,
  listProofModels,
  modelInfo,
  type ProofModel,
} from "../../../api/customListings";
import { errorMessage } from "../../../errors";
import { useData } from "../../../shell/query";
import { LINK } from "./ui";
import { ErrorText } from "../../../components/ui/ErrorText";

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
    <div className="flex flex-col gap-2">
      <ul className="m-0 flex list-none flex-col gap-[6px] p-0">
        {proofs.map((proof, i) => {
          const model = known(proof.model);
          return (
            <li
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-[8px] rounded-md border border-divider bg-neutral-100 px-[10px] py-[6px]"
            >
              <select
                className="input w-auto min-w-[170px] [justify-self:start] p-[4px_8px] text-md"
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
              <span className="hint block col-span-full row-start-2">{model?.why}</span>
              <span className="text-md tabular-nums">
                {model?.cost == null ? "" : dollars(model.cost)}
              </span>
              <button
                type="button"
                className="grid cursor-pointer place-items-center rounded-sm [border:0] [background:none] p-[4px] text-base text-ink-soft hover:not-disabled:[background:var(--color-neutral-200)] hover:not-disabled:text-danger disabled:cursor-not-allowed disabled:opacity-30"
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
        <ErrorText className="mt-[6px]">
          {`The models couldn't be loaded, so costs and Add proof wait: ${failed}`}
        </ErrorText>
      )}
      <div className="flex flex-wrap items-center gap-4 tabular-nums">
        <button
          type="button"
          className={`${LINK} text-md`}
          disabled={proofs.length >= MAX_PROOFS || models.length === 0}
          onClick={add}
        >
          <PlusIcon weight="bold" aria-hidden="true" /> Add proof
        </button>
        <span className="hint block">
          {proofs.length} {proofs.length === 1 ? "proof" : "proofs"} to pick from · about{" "}
          {dollars(perOrder)} per order
        </span>
      </div>
    </div>
  );
}

const NO_MODELS: ProofModel[] = [];

function useProofModels(): { models: ProofModel[]; failed: string | null } {
  const { data: models = NO_MODELS, error } = useData({
    queryKey: ["proof-models"],
    queryFn: listProofModels,
  });
  return { models, failed: error ? errorMessage(error) : null };
}
