import { EmptyState } from "../../../components/ui/EmptyState";
import type { Component } from "../../core/types";
import { plural } from "../../../plural";
import type { LayerEditor, Tool } from "../store";
import { PanelHead } from "./controls";
import { ImageChoices } from "./ImageSelect";
import type { LoadImage } from "../../core/build";
import { type RefObject, useState } from "react";
import { type Box, newLayersOn } from "../gestures";
import { ErrorText } from "../../../components/ui/ErrorText";
import { ComponentPreview } from "./ComponentPreview";
import { useFonts } from "../assets";

const STYLES = [
  {
    name: "Bold heading",
    fontFamily: "Anton",
    fontSize: 150,
    fontWeight: 400,
    text: "BIG NEWS",
    letterSpacing: 2,
  },
  {
    name: "Handwritten",
    fontFamily: "Caveat",
    fontSize: 130,
    fontWeight: 700,
    text: "Made with love",
  },
  {
    name: "Marker",
    fontFamily: "Permanent Marker",
    fontSize: 110,
    fontWeight: 400,
    text: "Gift idea!",
  },
  {
    name: "Elegant serif",
    fontFamily: "Playfair Display",
    fontSize: 110,
    fontWeight: 700,
    text: "Limited edition",
  },
  {
    name: "Script",
    fontFamily: "Pacifico",
    fontSize: 110,
    fontWeight: 400,
    text: "Happy birthday",
  },
  {
    name: "Clean sans",
    fontFamily: "Montserrat",
    fontSize: 90,
    fontWeight: 700,
    text: "UNISEX FIT",
    letterSpacing: 6,
  },
];
interface LibraryProps {
  editor: LayerEditor;
  components: Component[];
  size: { width: number; height: number };
  load: LoadImage;
  visible: RefObject<Box>;
}

export function Library({ tool, ...props }: LibraryProps & { tool: Tool }) {
  const [error, setError] = useState("");
  useFonts(
    tool === "text"
      ? STYLES.map((style) => ({ family: style.fontFamily, weight: style.fontWeight }))
      : [],
  );
  if (tool === "component") return <ComponentLibrary {...props} />;
  const { editor, size, load, visible } = props;
  const titles: Partial<Record<Tool, string>> = { text: "Text styles", sticker: "Stickers" };
  const component = editor.snapshot().component !== undefined;
  const create = () => newLayersOn({ size, visible: visible.current, component });
  const addPicture = async (src: string) => {
    try {
      if (tool === "sticker") return editor.add([create().sticker(src)]);
      const picture = await load(src);
      editor.add([create().image(src, picture)]);
    } catch {
      setError("Couldn't load that picture. Choose another or try again.");
    }
  };
  return (
    <>
      <PanelHead title={titles[tool] ?? "Image"} onClose={() => editor.setTool("select")} />
      <div className="flex flex-col gap-3 p-4">
        {tool === "text" ? (
          STYLES.map(({ name, ...style }) => (
            <button
              key={name}
              type="button"
              className="editor-text-style"
              aria-label={`Add ${name}`}
              style={{ fontFamily: `'${style.fontFamily}', sans-serif` }}
              onClick={() => editor.add([create().styledText(style)])}
            >
              <span className="block text-lg">{style.text}</span>
              <span className="text-xs text-ink-soft">{name}</span>
            </button>
          ))
        ) : (
          <ImageChoices stickersOnly={tool === "sticker"} onPick={(src) => void addPicture(src)} />
        )}
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </>
  );
}

function ComponentLibrary({ editor, components, size, load, visible }: LibraryProps) {
  return (
    <>
      <PanelHead title="Add component" onClose={() => editor.setTool("select")} />
      <div className="editor-component-grid">
        {components.map((component) => (
          <button
            key={component.id}
            type="button"
            className="editor-component-card"
            aria-label={`Add ${component.name}`}
            onClick={() =>
              editor.add([
                newLayersOn({ size, visible: visible.current, component: false }).copy(component),
              ])
            }
          >
            <ComponentPreview component={component} load={load} />
            <span className="block text-sm font-semibold">{component.name}</span>
            <span className="text-xs text-ink-soft">
              {plural(component.variables.length, "variable")}
            </span>
          </button>
        ))}
      </div>
      {components.length === 0 && (
        <EmptyState className="px-4 pb-4">No graphic components yet.</EmptyState>
      )}
    </>
  );
}
