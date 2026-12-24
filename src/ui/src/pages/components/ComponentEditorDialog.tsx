import { useState, useSyncExternalStore } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getGraphicComponent, type VersionedComponent } from "../../api/layers";
import { WideDialog } from "../../components/WideDialog";
import { ErrorText } from "../../components/ui/ErrorText";
import { usePictureLoader } from "../../layers/editor/assets";
import type { Insets } from "../../layers/editor/Canvas";
import { EditorDialog } from "../../layers/editor/EditorDialog";
import { EditorWorkspace } from "../../layers/editor/EditorWorkspace";
import { LayerEditor } from "../../layers/editor/store";
import { loadFailure, useEditorDoc } from "../../shell/query";
import { keptSearch } from "../editor/wayBack";
import { PreviewOn } from "./PreviewOn";
import { ComponentDocument } from "./componentFiles";
import { usePreviewImage } from "./usePreviewImage";
import { usePageUsable } from "../../telemetry/usable";

const INSETS: Insets = { left: 40, right: 384, top: 96, bottom: 136 };

/** Where the editor was opened from: the image in `?from=listing/entry`, with the copy in
 * `?selected=` still selected, else the library. */
function useWayBack() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const from = params.get("from") ?? "";
  const [listing, entry] = from.split("/").map(encodeURIComponent);
  const selected = params.get("selected");
  const query = new URLSearchParams(keptSearch(params.toString()));
  if (selected) query.set("selected", selected);
  const to = listing &&
    entry && {
      pathname: `/listings/${listing}/images/${entry}`,
      search: query.toString(),
    };
  return { from, back: () => navigate(to || "/graphic-components", { replace: Boolean(to) }) };
}

export function ComponentEditorDialog({ id }: { id: string }) {
  const file = useEditorDoc(["graphic-component", id], () => getGraphicComponent(id));
  const { back } = useWayBack();
  const failure = loadFailure(file);
  if (failure)
    return (
      <WideDialog title="Graphic component" footer={null} onClose={back}>
        <ErrorText>{failure}</ErrorText>
      </WideDialog>
    );
  return file.data ? <LoadedComponent file={file.data} /> : null;
}

/**
 * The component editor (interactions.md, *Opening the editors*): the image editor's canvas and
 * panel over one component's parts. Edits save to the library as they are made.
 */
function LoadedComponent({ file }: { file: VersionedComponent }) {
  const [editor] = useState(() => new LayerEditor(new ComponentDocument(file)));
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const { from, back } = useWayBack();
  const preview = usePreviewImage(from);
  const { context } = preview.data;
  const load = usePictureLoader(context.listing?.name);

  const component = state.component ?? file.component;
  usePageUsable(true);
  return (
    <EditorDialog
      title={component.name}
      crumb="Graphic components /"
      label="Component editor"
      aside={<PreviewOn preview={preview} />}
      editor={editor}
      onClose={back}
    >
      <EditorWorkspace
        editor={editor}
        components={[]}
        context={context}
        title={component.name}
        size={{ width: component.size[0], height: component.size[1] }}
        load={load}
        insets={INSETS}
        frameKey={component.id}
      />
    </EditorDialog>
  );
}
