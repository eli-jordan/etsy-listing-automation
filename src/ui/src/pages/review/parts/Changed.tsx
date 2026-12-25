import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";

/** On a flagged image that is another picture since: the seller looks again and approves. */
export const Changed = ({ className = "" }: { className?: string }) => (
  <span className={`inline-flex items-center gap-[6px] ${className}`}>
    <CheckIcon weight="bold" className="flex-none text-accent-2-700" aria-hidden="true" />
    Image changed
  </span>
);
