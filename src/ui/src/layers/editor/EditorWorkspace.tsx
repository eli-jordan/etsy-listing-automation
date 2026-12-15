import { Canvas, type CanvasProps } from "./Canvas";
import { useEditorKeys } from "./keys";
import { Panel, type PanelProps } from "./panel/Panel";

/** The canvas, its keyboard and the panel beside it, over an image's layers or a component's parts. */
export function EditorWorkspace(props: CanvasProps & PanelProps) {
  useEditorKeys(props.editor);
  return (
    <>
      <Canvas {...props} />
      <Panel {...props} />
    </>
  );
}
