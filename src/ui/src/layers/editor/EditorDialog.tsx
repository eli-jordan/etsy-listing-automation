import { ArrowsInIcon } from "@phosphor-icons/react/dist/csr/ArrowsIn";
import { ArrowsOutIcon } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import type { ReactNode } from "react";
import { IconButton } from "../../components/ui/IconButton";
import { SaveState } from "../../components/ui/SaveState";
import { WideDialog } from "../../components/WideDialog";
import type { LayerEditor } from "./store";
import { useEditorState } from "./useEditorState";
import { useFullScreen } from "./useFullScreen";
import { useLeaving } from "./useLeaving";
import "./chrome.css";

/** The dialog the image and component editors share: the app's title bar over the editor's own
 * look, filling the window when asked, with where its saves stand. Escape leaves the tool, then
 * the selection, then closes. `onClose` navigates away, which waits for the edits (`useLeaving`). */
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
  meta?: string;
  aside: ReactNode;
  editor: LayerEditor | null;
  onClose: () => void;
  children: ReactNode;
}) {
  const [full, toggleFull] = useFullScreen();
  useLeaving(editor);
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
      meta={
        <>
          {meta && (
            <span className="min-w-0 shrink-[99] truncate" title={meta}>
              {meta}
            </span>
          )}
          <span className="inline-flex flex-none items-center gap-3 [&>.btn]:min-h-0 [&>.btn]:py-1 [&>[role=alert]]:max-w-80 [&>[role=alert]]:min-w-0 [&>[role=alert]]:flex-auto [&>[role=alert]]:-my-1 [&>[role=alert]]:leading-[15px]">
            <EditorSaves editor={editor} />
          </span>
        </>
      }
      aside={
        <>
          {aside}
          <IconButton
            label={full ? "Leave full screen" : "Full screen"}
            aria-pressed={full}
            onClick={toggleFull}
          >
            {full ? <ArrowsInIcon aria-hidden="true" /> : <ArrowsOutIcon aria-hidden="true" />}
          </IconButton>
        </>
      }
      footer={null}
      full={full}
      className={full ? "" : "image-editor-dialog"}
      flush
      onClose={onClose}
      onEscape={escape}
    >
      <div className="layer-editor-chrome layer-editor-host absolute inset-0">
        {children}
        <ConflictNotice editor={editor} />
      </div>
    </WideDialog>
  );
}

const LEAVE_AGAIN = "Your edits aren’t saved. Leave again to discard them.";

/** Where the editor's saves stand, with what leaving again would do once it was held. */
export function EditorSaves({ editor }: { editor: LayerEditor | null }) {
  const state = useEditorState(editor);
  if (editor === null || state === null) return null;
  const { status, told } = state;
  const shown =
    told && status.kind === "error"
      ? { ...status, message: `${status.message}\n${LEAVE_AGAIN}` }
      : status;
  return <SaveState status={shown} onRetry={() => void editor.flush()} />;
}

/** What a save refused as stale offers: both choices keep the editor open. */
export function ConflictNotice({ editor }: { editor: LayerEditor | null }) {
  const state = useEditorState(editor);
  if (editor === null || state?.status.kind !== "conflict") return null;
  return (
    <div
      className="absolute top-4 right-[384px] left-[108px] z-20 mx-auto flex w-fit max-w-[640px] items-center gap-3 rounded-md border border-warning bg-surface px-4 py-2 text-sm [box-shadow:var(--shadow-md)] phone:static phone:mx-0 phone:w-full phone:max-w-none phone:flex-wrap phone:px-3 phone:text-md"
      role="alert"
    >
      <span className="whitespace-pre-line">
        {state.status.message}
        {state.told && `\n${LEAVE_AGAIN}`}
      </span>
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
