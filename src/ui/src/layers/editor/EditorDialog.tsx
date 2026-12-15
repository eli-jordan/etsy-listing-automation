import { ArrowsInIcon } from "@phosphor-icons/react/dist/csr/ArrowsIn";
import { ArrowsOutIcon } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import type { ReactNode } from "react";
import { WideDialog } from "../../components/WideDialog";
import type { LayerEditor } from "./store";
import { useFullScreen } from "./useFullScreen";
import "./chrome.css";

/** The dialog the image and component editors share: the app's title bar over the editor's own
 * look, filling the window when asked. Escape leaves the tool, then the selection, then closes. */
export function EditorDialog({
  crumb,
  title,
  label,
  meta,
  aside,
  editor,
  onClose,
  children,
}: {
  /** A quiet word before the title: what kind of thing it names. */
  crumb?: string;
  title: string;
  label: string;
  meta: ReactNode;
  aside: ReactNode;
  editor: LayerEditor | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const [full, toggleFull] = useFullScreen();
  const escape = () => {
    const state = editor?.snapshot();
    if (state && state.tool !== "select") editor?.setTool("select");
    else if (state && state.selection.length > 0) editor?.select([]);
    else onClose();
  };
  return (
    <WideDialog
      {...(crumb ? { crumb } : {})}
      title={title}
      label={label}
      meta={meta}
      aside={
        <>
          {aside}
          <button
            type="button"
            className="btn-icon"
            aria-label={full ? "Leave full screen" : "Full screen"}
            aria-pressed={full}
            onClick={toggleFull}
          >
            {full ? <ArrowsInIcon aria-hidden="true" /> : <ArrowsOutIcon aria-hidden="true" />}
          </button>
        </>
      }
      footer={null}
      full={full}
      className={full ? "" : "image-editor-dialog"}
      flush
      onClose={onClose}
      onEscape={escape}
    >
      <div className="layer-editor-chrome layer-editor-host absolute inset-0">{children}</div>
    </WideDialog>
  );
}

/** What a save refused as stale offers: both choices keep the editor open. */
export function ConflictNotice({ editor, message }: { editor: LayerEditor; message: string }) {
  return (
    <div
      className="absolute top-4 right-[384px] left-[108px] z-20 mx-auto flex w-fit max-w-[640px] items-center gap-3 rounded-md border border-warning bg-surface px-4 py-2 text-sm [box-shadow:var(--shadow-md)] phone:static phone:mx-0 phone:w-full phone:max-w-none phone:flex-wrap phone:px-3 phone:text-md"
      role="alert"
    >
      <span>{message}</span>
      <button
        type="button"
        className="btn btn-primary btn-sm shrink-0 phone:min-h-[44px] phone:flex-1"
        onClick={() => void editor.keepMine()}
      >
        Keep mine
      </button>
      <button
        type="button"
        className="btn btn-secondary btn-sm shrink-0 phone:min-h-[44px] phone:flex-1"
        onClick={() => void editor.takeTheirs()}
      >
        Use theirs
      </button>
    </div>
  );
}
