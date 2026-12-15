import { EmptyState } from "../../../components/ui/EmptyState";
import { newArt, newComponent, newImage, newText, partScale, scaled, SIZE } from "../../core/model";
import type { Component, Element } from "../../core/types";
import type { LayerEditor, Tool } from "../store";
import { PanelHead } from "./controls";
import { ImageChoices } from "./ImageSelect";
import type { LoadImage } from "../../core/build";
import { useState } from "react";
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
const DEFAULT_SIZE = { width: SIZE, height: SIZE };
interface LibraryProps {
  editor: LayerEditor;
  components: Component[];
  size?: { width: number; height: number };
  load?: LoadImage;
}

export function Library({ tool, ...props }: LibraryProps & { tool: Tool }) {
  const [error, setError] = useState("");
  useFonts(
    tool === "text" && props.load
      ? STYLES.map((style) => ({ family: style.fontFamily, weight: style.fontWeight }))
      : [],
  );
  if (tool === "component") return <ComponentLibrary {...props} />;
  const { editor, size = DEFAULT_SIZE, load } = props;
  const at = { x: size.width / 2, y: size.height / 2 };
  const title = {
    text: "Text styles",
    sticker: "Stickers",
    image: "Image",
    select: "Image",
    shape: "Image",
  }[tool];
  const scale = editor.snapshot().component ? partScale(size) : 1;
  const add = (element: Element) => editor.add([scaled(element, scale)]);
  const addPicture = async (src: string) => {
    try {
      add(tool === "sticker" ? newArt(src, at) : newImage(src, at, await load?.(src)));
    } catch {
      setError("Couldn't load that picture. Choose another or try again.");
    }
  };
  return (
    <>
      <PanelHead title={title} onClose={() => editor.setTool("select")} />
      <div className="flex flex-col gap-3 p-4">
        {tool === "text" ? (
          STYLES.map(({ name, ...style }) => (
            <button
              key={name}
              type="button"
              className="editor-text-style"
              aria-label={`Add ${name}`}
              style={{ fontFamily: `'${style.fontFamily}', sans-serif` }}
              onClick={() => add(newText(style, at))}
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

export function ComponentLibrary({
  editor,
  components,
  size = { width: SIZE, height: SIZE },
  load,
}: LibraryProps) {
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
                newComponent(
                  component,
                  { x: size.width * 0.72, y: size.height * 0.72 },
                  Math.round(
                    Math.min(
                      1,
                      (Math.min(size.width, size.height) * 0.32) / Math.max(...component.size),
                    ) * 100,
                  ) / 100,
                ),
              ])
            }
          >
            {load && <ComponentPreview component={component} load={load} />}
            <span className="block text-sm font-semibold">{component.name}</span>
            <span className="text-xs text-ink-soft">
              {component.variables.length} variable{component.variables.length === 1 ? "" : "s"}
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
