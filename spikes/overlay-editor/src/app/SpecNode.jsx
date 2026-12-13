// SPIKE, throwaway. The react-konva interpreter: a described tree to elements. Knows no element
// types; the caller adds editor handlers to top-level nodes only.
import Konva from "konva";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Ellipse, Group, Image, Line, Rect, Text, TextPath } from "react-konva";
import { finish, konvaAttrs } from "../core/describe.js";
import { loadImage } from "./assets.js";

const COMPONENTS = { Group, Image, Rect, Text, TextPath, Ellipse, Line };

/** Lets a render page know when every picture has loaded. */
export const AssetReport = createContext(() => {});

function useAsset(src) {
  const report = useContext(AssetReport);
  const [img, setImg] = useState(null);
  useEffect(() => {
    let live = true;
    if (!src) return setImg(null);
    loadImage(src)
      .then((i) => {
        if (!live) return;
        setImg(i);
        report(src, "loaded");
      })
      .catch(() => report(src, "failed"));
    return () => {
      live = false;
    };
  }, [src, report]);
  return src ? img : null;
}

export function SpecNode({ spec, handlers, nodeRef }) {
  const Component = COMPONENTS[spec.className];
  const ref = useRef(null);
  const image = useAsset(spec.attrs.src);
  // After every commit React has set the Konva attrs, so the shared finishing step sees what Node sees.
  useLayoutEffect(() => {
    if (!ref.current) return;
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
      {spec.children?.map((child, i) => <SpecNode key={child.attrs.id ?? i} spec={child} />)}
    </Component>
  );
}
