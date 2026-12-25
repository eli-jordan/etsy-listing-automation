import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PushPinIcon } from "@phosphor-icons/react/dist/csr/PushPin";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import type { ReviewSetupLine } from "../../../api/batches";

const PART = {
  garment: "Garment profile",
  description: "Description template",
  pricing: "Pricing plan",
} as const;

const named = ({ part, name }: ReviewSetupLine) =>
  part === "description" ? `${name} description` : name;

const about = (line: ReviewSetupLine) => (line.about === null ? "" : `, ${line.about}`);

/** One part, with a sign for how it stands to the batch's: a tick is the same, amber with a
 * warning differs, and a pin differs because the seller kept it. */
function Part({ line }: { line: ReviewSetupLine }) {
  switch (line.state) {
    case "same":
      return (
        <>
          <CheckIcon
            weight="bold"
            className="flex-none text-[13px] text-accent-2-700"
            aria-hidden="true"
          />
          <span className="truncate">
            {named(line)}
            {about(line)}
            <span className="sr-only">, same as the batch</span>
          </span>
        </>
      );
    case "open":
      return (
        <>
          <WarningIcon weight="fill" className="flex-none text-[13px]" aria-hidden="true" />
          <span className="truncate">
            {named(line)}
            {about(line)}
            <span className="sr-only">, not the batch&apos;s</span>
          </span>
        </>
      );
    case "kept":
      return (
        <>
          <PushPinIcon
            weight="fill"
            className="flex-none text-[13px] text-ink-muted"
            aria-hidden="true"
          />
          <span className="truncate">
            {named(line)}
            <b className="max-[1360px]:sr-only"> kept</b>
            {about(line)}
          </span>
        </>
      );
  }
}

const OPEN =
  "-mx-[4px] rounded-pill px-[8px] max-[1360px]:px-[7px] font-bold text-warning-ink bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-neutral-100))]";
/** Open, it has the look of its place. */
const PRESSED =
  "flex min-w-0 cursor-pointer items-center gap-[6px] rounded-pill border-0 py-0 text-[length:inherit] leading-[inherit] font-[inherit] [font-weight:inherit] max-[1360px]:gap-[5px]";
/** As wide as its words alone, so what is beside it stays where it is. */
const AGAIN = `${PRESSED} -mx-[8px] bg-transparent px-[8px] text-[color:inherit] hover:[background:var(--color-neutral-200)]`;

const IN_LINE =
  "mt-[2px] flex h-[1.4em] items-center gap-[14px] text-md max-[1360px]:gap-[8px] max-[1360px]:text-sm";
/** Its lines stand too close for a finger, so what is pressed reaches past its own. */
const STACKED =
  "grid justify-items-start gap-[3px] text-md [&>li]:max-w-full [&_button]:relative [&_button]:after:absolute [&_button]:after:-inset-y-[11px] [&_button]:after:inset-x-0 [&_button]:after:content-['']";

/** What a listing is made with. When it doesn't fit, the garment and the description are cut
 * and the price stays whole. A part that isn't the batch's points at the question about it, and one
 * the seller has settled asks again. */
export function SetupLine({
  setup,
  canAsk,
  onAsk,
  onPoint,
  stacked = false,
}: {
  setup: readonly ReviewSetupLine[];
  canAsk: (line: ReviewSetupLine) => boolean;
  onAsk: (line: ReviewSetupLine) => void;
  /** None while nothing is asked, as on an approved listing. */
  onPoint: (() => void) | null;
  /** Each part has a line of its own. */
  stacked?: boolean;
}) {
  const pressOf = (line: ReviewSetupLine) => {
    if (line.state === "open") return onPoint && { onClick: onPoint, className: `${PRESSED} px-0` };
    if (!canAsk(line)) return null;
    const title = `${PART[line.part]}. Press to choose again.`;
    return { onClick: () => onAsk(line), className: AGAIN, title };
  };
  return (
    <ul
      aria-label="Made with"
      className={`m-0 list-none p-0 leading-[1.4] whitespace-nowrap ${stacked ? STACKED : IN_LINE}`}
    >
      {setup.map((line) => {
        const press = pressOf(line);
        return (
          <li
            key={line.part}
            title={PART[line.part]}
            className={`flex items-center gap-[6px] max-[1360px]:gap-[5px] ${line.part === "pricing" ? "flex-none" : "min-w-0"} ${line.state === "open" ? OPEN : ""}`}
          >
            {press ? (
              <button type="button" {...press}>
                <Part line={line} />
              </button>
            ) : (
              <Part line={line} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
