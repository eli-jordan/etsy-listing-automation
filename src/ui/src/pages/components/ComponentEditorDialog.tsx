import { ArrowsInIcon } from "@phosphor-icons/react/dist/csr/ArrowsIn";
import { ArrowsOutIcon } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getGraphicComponent, type LayerContext, type VersionedComponent } from "../../api/layers";
import { WideDialog } from "../../components/WideDialog";
import { SaveState } from "../../components/ui/SaveState";
import { ErrorText } from "../../components/ui/ErrorText";
import { Canvas } from "../../layers/editor/Canvas";
import { Dock } from "../../layers/editor/Dock";
import { pictureLoader } from "../../layers/editor/assets";
import { useAssetVersion } from "../../layers/editor/assetVersion";
import { commandFor, run } from "../../layers/editor/keys";
import { Panel } from "../../layers/editor/panel/Panel";
import { LayerEditor } from "../../layers/editor/store";
import { useFullScreen } from "../../layers/editor/useFullScreen";
import { useData } from "../../shell/query";
import { componentFiles } from "./componentFiles";
import { useComponentPreview } from "./ComponentPreviewContext";

export function ComponentEditorDialog({ id }: { id: string }) {
  const file = useData({
    queryKey: ["graphic-component", id],
    queryFn: () => getGraphicComponent(id),
  });
  if (file.error) return <ErrorText>{file.error.message}</ErrorText>;
  if (!file.data) return null;
  return <LoadedComponent file={file.data} />;
}

function LoadedComponent({ file }: { file: VersionedComponent }) {
  const [editor] = useState(() => {
    const { transport, loadFiles } = componentFiles(file.component.id);
    return new LayerEditor(
      { layers: file.component.elements, version: file.version },
      transport,
      undefined,
      undefined,
      undefined,
      { initial: file.component, loadFiles },
    );
  });
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const component = state.component ?? file.component;
  const [full, toggleFull] = useFullScreen();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const from = params.get("from") ?? "";
  const preview = useComponentPreview(from);
  const close = async () => {
    const saved = await editor.flush();
    if (!saved.written || editor.snapshot().status.kind === "conflict") return;
    const [listing, entry] = from.split("/");
    const selected = params.get("selected");
    const query = selected ? `?selected=${encodeURIComponent(selected)}` : "";
    const back =
      listing && entry
        ? `/listings/${encodeURIComponent(listing)}/images/${encodeURIComponent(entry)}${query}`
        : "/graphic-components";
    navigate(back);
  };
  const escape = () => {
    if (state.tool !== "select") editor.setTool("select");
    else if (state.selection.length) editor.select([]);
    else void close();
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const command = commandFor(event);
      if (!command || command === "deselect") return;
      event.preventDefault();
      run(editor, command);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editor]);
  return (
    <WideDialog
      title={`Graphic components / ${component.name}`}
      label="Component editor"
      meta={<SaveState status={state.status} onRetry={() => void editor.flush()} />}
      aside={
        <>
          {preview.picker}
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
      onClose={() => void close()}
      onEscape={escape}
    >
      <div className="layer-editor-chrome layer-editor-host absolute inset-0">
        <ComponentArea editor={editor} data={preview.data} />
        {state.status.kind === "conflict" && (
          <div
            role="alert"
            className="absolute top-4 left-4 flex max-w-[650px] items-center gap-2 rounded-md bg-surface p-3 [box-shadow:var(--shadow-md)]"
          >
            <span>{state.status.message}</span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void editor.keepMine()}
            >
              Keep mine
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void editor.takeTheirs()}
            >
              Use theirs
            </button>
          </div>
        )}
      </div>
    </WideDialog>
  );
}

function ComponentArea({ editor, data }: { editor: LayerEditor; data: LayerContext }) {
  const state = useSyncExternalStore(editor.subscribe, editor.snapshot);
  const component = state.component;
  const version = useAssetVersion();
  const load = useMemo(() => pictureLoader(data.assets, version), [data.assets, version]);
  if (!component) return null;
  const size = { width: component.size[0], height: component.size[1] };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}"><defs><pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><rect width="32" height="32" fill="white"/><path d="M0 0h16v16H0zM16 16h16v16H16z" fill="#efeeea"/></pattern></defs><rect width="100%" height="100%" fill="url(#grid)"/></svg>`;
  const background = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return (
    <>
      <Canvas
        editor={editor}
        layers={state.layers}
        selection={state.selection}
        components={[]}
        draft={component}
        context={data.context}
        background={background}
        size={size}
        load={load}
        insets={{ left: 64, right: 384, top: 64, bottom: 136 }}
        frameKey={component.id}
        onSelect={editor.select}
        onChange={editor.change}
      >
        {(addText) => <Dock editor={editor} state={state} onText={addText} />}
      </Canvas>
      <Panel
        editor={editor}
        components={[]}
        context={data.context}
        background={background}
        title={component.name}
        size={size}
        assets={data.assets}
        load={load}
      />
    </>
  );
}
