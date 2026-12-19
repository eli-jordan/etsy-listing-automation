import { StackPlusIcon } from "@phosphor-icons/react/dist/csr/StackPlus";
import { useNavigate } from "react-router-dom";
import type { Settled } from "../../../hooks/writeLoop";
import { newBatchPath } from "../../batches/batchIndex";
import { PIN_ACCENT, ROUND_PIN } from "./PinnedActions";

/** A listing template's round Start batch, where a listing has Deploy (plan P5, spec R10): it
 * writes the edits, then opens the new batch flow with the template chosen (spec O4). A template
 * not named yet has nothing to start from. */
export function StartBatchPin({
  template,
  flush,
}: {
  template: string;
  flush: () => Promise<Settled>;
}) {
  const navigate = useNavigate();

  async function start() {
    const settled = await flush();
    if (settled.written) navigate(newBatchPath(template));
  }

  return (
    <button
      type="button"
      className={`${ROUND_PIN} ${PIN_ACCENT}`}
      aria-label="Start batch"
      title={template === "" ? "Name the template to start a batch" : undefined}
      disabled={template === ""}
      onClick={() => void start()}
    >
      <StackPlusIcon weight="bold" aria-hidden="true" />
    </button>
  );
}
