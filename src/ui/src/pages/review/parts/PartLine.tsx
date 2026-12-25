import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PushPinIcon } from "@phosphor-icons/react/dist/csr/PushPin";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReviewSetupLine } from "../../../api/batches";
import { LABEL, saysOf } from "../setupWords";

const SIGN = {
  same: <CheckIcon weight="bold" className="text-accent-2-700" />,
  open: <WarningIcon weight="fill" />,
  kept: <PushPinIcon weight="fill" className="text-ink-muted" />,
};
const SPOKEN = { same: ", same as the batch", open: ", not the batch's", kept: "" };

/** One part, with a sign for how it stands to the batch's: a tick is the same, amber with a
 * warning differs, and a pin differs because the seller kept it. */
export function PartLine({ line }: { line: ReviewSetupLine }) {
  return (
    <span
      className={`flex min-w-0 items-center gap-[6px] max-[1360px]:gap-[5px] ${line.state === "open" ? "-mx-[4px] rounded-pill bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-neutral-100))] px-[8px] font-bold text-warning-ink max-[1360px]:px-[7px]" : ""}`}
    >
      <span aria-hidden="true" className="flex flex-none text-[13px]">
        {SIGN[line.state]}
      </span>
      <span className="truncate">
        <span className={line.state === "open" ? "" : "text-ink-muted"}>{LABEL[line.part]}</span>{" "}
        {saysOf(line)}
        <span className="sr-only">{SPOKEN[line.state]}</span>
      </span>
    </span>
  );
}
