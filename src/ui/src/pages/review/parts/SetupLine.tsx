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
  "-mx-[4px] rounded-pill px-[8px] font-bold text-warning-ink bg-[color-mix(in_srgb,var(--color-warning)_22%,var(--color-neutral-100))]";

/** What a listing is made with. When it doesn't fit, the garment and the description are cut
 * and the price stays whole. */
export function SetupLine({ setup }: { setup: readonly ReviewSetupLine[] }) {
  return (
    <ul
      aria-label="Made with"
      className="m-0 mt-[2px] flex h-[1.4em] list-none items-center gap-[14px] p-0 text-md leading-[1.4] whitespace-nowrap max-[1360px]:gap-[11px] max-[1360px]:text-sm"
    >
      {setup.map((line) => (
        <li
          key={line.part}
          title={PART[line.part]}
          className={`flex items-center gap-[6px] ${line.part === "pricing" ? "flex-none" : "min-w-0"} ${line.state === "open" ? OPEN : ""}`}
        >
          <Part line={line} />
        </li>
      ))}
    </ul>
  );
}
