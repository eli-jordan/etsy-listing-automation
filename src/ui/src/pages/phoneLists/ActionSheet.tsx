import { PhoneSheet } from "../../phone/PhoneSheet";

export type SheetAction =
  | { kind: "link"; label: string; href: string }
  | { kind: "action"; label: string; onSelect: () => void; danger?: boolean };

/** A row of the sheet: a link or a button, full width, with the press colour of a native sheet. */
const ACTION =
  "flex min-h-[52px] cursor-pointer items-center justify-center px-3 py-0 font-[inherit] text-base leading-[inherit] font-semibold no-underline active:[background:color-mix(in_srgb,var(--color-text)_7%,transparent)]";
const ROW = `m-sheet__action ${ACTION} rounded-none [border:0] [background:transparent]`;

export function ActionSheet({
  title,
  actions,
  onClose,
}: {
  title: string;
  actions: SheetAction[];
  onClose: () => void;
}) {
  return (
    <PhoneSheet
      title={title}
      onClose={onClose}
      done={false}
      className="m-sheet [&_.phone-sheet\_\_head]:justify-center [&_.phone-sheet\_\_head]:mb-3 [&_.phone-sheet\_\_title]:m-0 [&_.phone-sheet\_\_title]:font-body [&_.phone-sheet\_\_title]:text-base [&_.phone-sheet\_\_title]:font-semibold [&_.phone-sheet\_\_title]:text-center [&_.phone-sheet\_\_title]:[overflow-wrap:anywhere] [&_.phone-sheet\_\_title]:text-ink-muted"
    >
      <div className="m-sheet__actions flex flex-col overflow-hidden rounded-md border border-divider [&>*+*]:[border-top:1px_solid_var(--color-divider)]">
        {actions.map((action) =>
          action.kind === "link" ? (
            <a
              key={action.label}
              className={`${ROW} text-accent-700`}
              href={action.href}
              target="_blank"
              rel="noreferrer"
              onClick={onClose}
            >
              {action.label}
            </a>
          ) : (
            <button
              key={action.label}
              type="button"
              className={`${ROW} ${action.danger ? "text-danger" : "text-accent-700"}`}
              onClick={() => {
                onClose();
                action.onSelect();
              }}
            >
              {action.label}
            </button>
          ),
        )}
      </div>
      <button
        type="button"
        className={`m-sheet__action ${ACTION} mt-2 w-full rounded-md border border-divider [background:transparent] text-text`}
        onClick={onClose}
      >
        Cancel
      </button>
    </PhoneSheet>
  );
}
