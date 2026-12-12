// SPIKE, throwaway. The browser interpreter: a described tree to react-konva elements. Knows no
// layer types; only top-level layers get the editor's drag, select and transform handlers.
import Konva from "konva";
import { createContext, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { Group, Image, Rect, Text } from "react-konva";
import useImage from "use-image";
import { finish, konvaAttrs } from "./describe.js";

const COMPONENTS = { Group, Image, Rect, Text };

/** Lets the render page know when every picture has loaded. */
export const AssetReport = createContext(() => {});

function useSource(src) {
  const report = useContext(AssetReport);
  const [img, status] = useImage(src ?? "");
  useEffect(() => {
    if (src) report(src, status);
  }, [report, src, status]);
  return src ? img : null;
}

export function SpecNode({ spec, handlers, nodeRef }) {
  const Component = COMPONENTS[spec.className];
  const ref = useRef(null);
  const image = useSource(spec.attrs.src);
  // After every commit: React has set the Konva attrs, so the shared finishing step sees what Node sees.
  useLayoutEffect(() => {
    if (!ref.current) return; // still waiting for its picture
    finish(Konva, ref.current, spec.attrs, image);
    ref.current.getLayer()?.batchDraw();
  });
  if (spec.attrs.src && !image) return null;
  return (
    <Component
      ref={(n) => {
        ref.current = n;
        nodeRef?.(n);
      }}
      {...konvaAttrs(spec.attrs)}
      {...handlers}
    >
      {spec.children?.map((child, i) => <SpecNode key={i} spec={child} />)}
    </Component>
  );
}
