import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";

export const Says = ({ children }: { children: string | null }) =>
  children && (
    <span title={children} className="line-clamp-2 leading-[1.3] whitespace-normal">
      {children}
    </span>
  );

/** What was done last, with the way to take it back. */
export function Undo({ says, onUndo }: { says: string | null; onUndo: () => void }) {
  return (
    <>
      <CheckIcon weight="bold" className="flex-none text-accent-2-700" aria-hidden="true" />
      <Says>{says}</Says>
      <button type="button" className="btn-link ml-[4px]" onClick={onUndo}>
        Undo
      </button>
    </>
  );
}
