import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { useNow } from "../../hooks/useNow";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CopyIcon } from "@phosphor-icons/react/dist/csr/Copy";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useIsPhone } from "../../phone/usePhone";
import { PhoneSheet } from "../../phone/PhoneSheet";
import { timeAgo } from "./timeAgo";

/** "Saved 2 minutes ago", kept current. */
export function SavedAgo({ savedAt }: { savedAt: number }) {
  const now = useNow();
  return <>Saved {timeAgo(savedAt, now)}</>;
}

/** The file a document saves to, and the kind of file the chip's card calls it. */
export interface SavedFile {
  path: string;
  subject: "listing" | "listing-template";
}

/** How long ago the document was saved, opening a card with the path it was saved to. */
export function SavedChip({ path, savedAt, subject }: SavedFile & { savedAt: number }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const cardId = useId();
  const title = subject === "listing-template" ? "Listing template file" : "Listing file";
  const close = useCallback(() => setOpen(false), []);

  const phone = useIsPhone();
  // The phone's sheet is portalled out of `rootRef`, so a tap on its Copy reads as outside.
  useMenuDismiss(open && !phone, rootRef, setOpen);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  function copy() {
    // `navigator.clipboard` is absent on an insecure origin.
    void navigator.clipboard
      ?.writeText(path)
      .then(() => setCopied(true))
      .catch(() => undefined);
  }

  const card = (
    <>
      <div className="save-card__path phone:[.phone-sheet_&]:wrap-anywhere">
        <span className="[font-family:ui-monospace,_'Cascadia_Mono',_Menlo,_monospace] [.save-card\_\_path_&]:flex-1 [.save-card\_\_path_&]:text-[12px] [.save-card\_\_path_&]:wrap-anywhere [.save-card\_\_path_&]:[user-select:all]">
          {path}
        </span>
        <button
          type="button"
          className="save-card__copy phone:[.phone-sheet_&]:min-h-[40px] phone:[.phone-sheet_&]:px-3 phone:[.phone-sheet_&]:text-md"
          onClick={copy}
        >
          {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="mt-2 text-[12.5px] text-ink-60 phone:[.phone-sheet_&]:mt-2">
        <SavedAgo savedAt={savedAt} />, automatically
      </div>
    </>
  );

  return (
    <div className="save-chip phone-landscape:[.page-head--editor_&]:min-w-0" ref={rootRef}>
      <button
        type="button"
        className="save-chip__trigger phone:min-h-[44px] phone:my-[-10px] phone-landscape:[.page-head--editor_&]:block phone-landscape:[.page-head--editor_&]:max-w-full phone-landscape:[.page-head--editor_&]:overflow-hidden phone-landscape:[.page-head--editor_&]:text-ellipsis phone-landscape:[.page-head--editor_&]:whitespace-nowrap phone-landscape:[.page-head--editor_&]:leading-[42px] phone-landscape:[.page-head--editor_&>*]:align-middle"
        aria-expanded={open}
        aria-controls={open && !phone ? cardId : undefined}
        {...(phone ? { "aria-haspopup": "dialog" as const } : {})}
        title="Where this is saved"
        onClick={() => setOpen((current) => !current)}
      >
        <span
          className="size-[6px] flex-none rounded-pill bg-accent-2 phone-landscape:[.page-head--editor_&]:inline-block phone-landscape:[.page-head--editor_&]:mr-[5px]"
          aria-hidden="true"
        />
        <SavedAgo savedAt={savedAt} />
        <CaretDownIcon
          className="save-chip__caret phone-landscape:[.page-head--editor_&]:ml-[5px]"
          aria-hidden="true"
        />
      </button>
      {phone && (
        <PhoneSheet open={open} title={title} onClose={close}>
          {card}
        </PhoneSheet>
      )}
      {open && !phone && (
        <div className="save-card" id={cardId} role="dialog" aria-label={title}>
          <div className="mb-2 text-[12.5px] font-semibold text-ink-60">{title}</div>
          {card}
        </div>
      )}
    </div>
  );
}
