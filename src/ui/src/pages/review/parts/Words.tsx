import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { Fragment } from "react";
import type { ReviewListing } from "../../../api/batches";

const KEPT_WHOLE = "T-Shirt";

/** The text, never broken at the hyphen of "T-Shirt". */
function Joined({ text }: { text: string }) {
  return text.split(KEPT_WHOLE).map((part, at) => (
    <Fragment key={at}>
      {at > 0 && <span className="whitespace-nowrap">{KEPT_WHOLE}</span>}
      {part}
    </Fragment>
  ));
}

function Missing({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center gap-[8px] text-warning-ink">
      <WarningIcon weight="fill" className="flex-none" aria-hidden="true" />
      {children}
    </span>
  );
}

/** A listing's title and lead as they read, with room at the right for the sign of an edit. */
export function Words({ listing: { title, lead } }: { listing: ReviewListing }) {
  return (
    <>
      <h2 className="m-0 mb-[8px] py-[5px] pr-[44px] tracking-[-0.01em] [font:600_var(--title)/1.24_var(--font-heading)] [text-wrap:pretty]">
        {title === "" ? <Missing>No title yet</Missing> : <Joined text={title} />}
      </h2>
      <p className="m-0 py-[5px] pr-[34px] [font:400_var(--lead)/1.5_var(--font-body)] [text-wrap:pretty]">
        {lead === "" ? <Missing>No lead yet</Missing> : <Joined text={lead} />}
      </p>
    </>
  );
}
