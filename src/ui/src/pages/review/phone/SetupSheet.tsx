import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import type { BatchReview, ReviewSetupLine, SetupPart } from "../../../api/batches";
import { PhoneSheet } from "../../../phone/PhoneSheet";
import { SetupFacts } from "../parts/SetupFacts";
import { LABEL } from "../setupWords";
import { SHEET } from "./look";

const DOES = "btn-quiet min-h-[44px] text-md";

/** What a listing is made with, over the lower part of a phone: each part with its file and what is
 * in it, and the way to change it. */
export const SetupSheet = ({
  setup,
  batchs,
  canAsk,
  onAsk,
  onEdit,
  onClose,
}: {
  setup: readonly ReviewSetupLine[];
  batchs: BatchReview["setup"];
  canAsk: (line: ReviewSetupLine) => boolean;
  onAsk: (line: ReviewSetupLine) => void;
  onEdit: (part: SetupPart) => void;
  onClose: () => void;
}) => (
  <PhoneSheet title="Made with" onClose={onClose} className={SHEET}>
    {setup.map((line) => (
      <section
        key={line.part}
        aria-label={LABEL[line.part]}
        className="px-[5px] pt-[14px] [&+section]:[border-top:1px_solid_var(--color-divider)]"
      >
        <p aria-hidden="true" className="m-0 text-sm text-ink-muted">
          {LABEL[line.part]}
        </p>
        <SetupFacts line={line} batchs={batchs[line.part]} />
        <div className="flex gap-[22px]">
          <button type="button" onClick={() => onEdit(line.part)} className={DOES}>
            Open in the editor <ArrowSquareOutIcon className="text-[14px]" aria-hidden="true" />
          </button>
          {canAsk(line) && (
            <button type="button" onClick={() => onAsk(line)} className={DOES}>
              Choose again
            </button>
          )}
        </div>
      </section>
    ))}
  </PhoneSheet>
);
