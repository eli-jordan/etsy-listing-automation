import { useEffect, useMemo, useState } from "react";
import { fontFileUrl } from "../../api/layerAssets";
import type { Drawable, LoadImage } from "../core/build";
import { sizedSvg } from "../core/describe";
import { useAssetVersion } from "./assetVersion";
import { pictureUrl } from "./pictureUrl";

function picture(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${url}`));
    image.src = url;
  });
}

/** An SVG is drawn at the size the Node renderer rasterises it at (P5, `sizedSvg`). */
export async function loadPicture(url: string): Promise<HTMLImageElement> {
  if (!url.split("?")[0]?.toLowerCase().endsWith(".svg")) return picture(url);
  const svg = sizedSvg(await (await fetch(url)).text());
  return picture(URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })));
}

/** Loads a picture value as the renderer would: a sticker from its route, an asset id from the
 * layer context's URLs, anything else (the scene) as the URL it is. Each loads once, unless it
 * failed. */
export function pictureLoader(assets: Readonly<Record<string, string>>, version = 0): LoadImage {
  const loaded = new Map<string, Promise<HTMLImageElement>>();
  return (src) => {
    const url = pictureUrl(src, assets, version);
    const known = loaded.get(url);
    if (known) return known;
    const next = loadPicture(url);
    loaded.set(url, next);
    next.catch(() => loaded.delete(url));
    return next;
  };
}

export function usePictureLoader(assets: Readonly<Record<string, string>>): LoadImage {
  const version = useAssetVersion();
  return useMemo(() => pictureLoader(assets, version), [assets, version]);
}

/** The last picture that loaded, whose `src` may still be the one before, and whether `src`
 * failed to. */
export function usePicture(src: unknown, load: LoadImage) {
  const [loaded, setLoaded] = useState<{ src: string; drawable: Drawable } | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (typeof src !== "string") return;
    let live = true;
    load(src).then(
      (drawable) => {
        if (!live) return;
        setLoaded({ src, drawable });
        setFailed(null);
      },
      () => live && setFailed(src),
    );
    return () => {
      live = false;
    };
  }, [src, load, attempt]);
  return {
    loaded,
    failed: failed !== null && failed === src,
    retry: () => {
      setFailed(null);
      setAttempt(attempt + 1);
    },
  };
}

export const useLoaded = (src: unknown, load: LoadImage) => usePicture(src, load).loaded;

const requested = new Map<string, Promise<void>>();

function loadFont(key: string): Promise<void> {
  const known = requested.get(key);
  if (known) return known;
  const [family = "", weight = "400"] = key.split("|");
  const face = new FontFace(family, `url(${fontFileUrl(family, weight === "700" ? 700 : 400)})`, {
    weight,
  });
  const pending = face
    .load()
    .then((done) => {
      document.fonts.add(done);
    })
    .catch((error: unknown) => {
      requested.delete(key);
      throw error;
    });
  requested.set(key, pending);
  return pending;
}

/** Loads each font the layers draw from the app's font cache, the file the Node renderer
 * draws with; answers a number that grows as fonts arrive, so the canvas draws again. A font
 * that can't be fetched leaves the browser's fallback until another consumer retries it. */
export function useFonts(fonts: readonly { family: string; weight: number }[]): number {
  const [arrived, setArrived] = useState(0);
  const wanted = fonts.map((f) => `${f.family}|${f.weight}`).join(",");
  useEffect(() => {
    let live = true;
    for (const key of wanted.split(",").filter(Boolean)) {
      void loadFont(key).then(
        () => {
          if (live) setArrived((n) => n + 1);
        },
        () => undefined,
      );
    }
    return () => {
      live = false;
    };
  }, [wanted]);
  return arrived;
}
