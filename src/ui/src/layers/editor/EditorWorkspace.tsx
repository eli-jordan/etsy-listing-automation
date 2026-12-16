import { useRef } from "react";
import { Canvas, type CanvasProps } from "./Canvas";
import { useEditorKeys } from "./keys";
import { Panel, type PanelProps } from "./panel/Panel";

/** The canvas, its keyboard and the panel beside it, over an image's layers or a component's parts. */
export function EditorWorkspace(props: Omit<CanvasProps & PanelProps, "visible">) {
  useEditorKeys(props.editor);
  const visible = useRef({ x: 0, y: 0, ...props.size });
  return (
    <>
      <Canvas {...props} visible={visible} />
      <Panel {...props} visible={visible} />
    </>
  );
}
