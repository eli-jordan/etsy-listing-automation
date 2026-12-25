import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { Link } from "react-router-dom";

export const BackToBatch = ({ url }: { url: string }) => (
  <Link
    to={url}
    aria-label="Back to the batch"
    className="-mr-[6px] -ml-[10px] grid size-[36px] flex-none place-items-center rounded-[50%] text-[17px] text-ink-muted hover:bg-neutral-200"
  >
    <ArrowLeftIcon weight="bold" aria-hidden="true" />
  </Link>
);
