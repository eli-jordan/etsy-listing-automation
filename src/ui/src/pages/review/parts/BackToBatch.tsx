import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { Link } from "react-router-dom";

export const BackToBatch = ({
  url,
  className = "-mr-[6px] -ml-[10px] size-[36px] text-[17px] text-ink-muted",
}: {
  url: string;
  /** Its size. */
  className?: string;
}) => (
  <Link
    to={url}
    aria-label="Back to the batch"
    className={`grid flex-none place-items-center rounded-[50%] hover:bg-neutral-200 ${className}`}
  >
    <ArrowLeftIcon weight="bold" aria-hidden="true" />
  </Link>
);
