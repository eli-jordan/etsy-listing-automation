import { useEffect, useState } from "react";

export const LAYERS_FAILED = "The layers failed to render. This is the plain mockup.";

const LAYERS = /&layers=1\b/;

/** The same gallery mockup's picture as its bare scene. */
export const withoutLayers = (url: string) => url.replace(LAYERS, "");

/** A gallery mockup's picture: `url`, or the same one without its layers when the server can't
 * draw them, which the page must say (`failed`). A changed `url` is tried anew. */
export function useLayersShown(url: string): { src: string; failed: boolean } {
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    if (!LAYERS.test(url)) return;
    const picture = new Image();
    picture.onerror = () => setRefused(url);
    picture.src = url;
    return () => {
      picture.onerror = null;
    };
  }, [url]);
  const failed = refused === url;
  return { src: failed ? withoutLayers(url) : url, failed };
}
