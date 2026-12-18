import { useEffect, useMemo, useState } from "react";
import { fontFileUrl, layerPictureUrl } from "../../api/layerAssets";
import type { Drawable, LoadImage } from "../core/build";
import { sizedSvg } from "../core/describe";
import { useAssetVersion } from "./assetVersion";

function picture(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${url}`));
    image.src = url;
  });
}

export async function pictureOf(file: Blob): Promise<HTMLImageElement> {
  const address = URL.createObjectURL(file);
  try {
    return await picture(address);
  } finally {
    URL.revokeObjectURL(address);
  }
}

/** An SVG is drawn at the size the Node renderer rasterises it at (P5, `sizedSvg`). */
export async function loadPicture(url: string): Promise<HTMLImageElement> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`Could not load ${url}`);
  const type = answer.headers.get("Content-Type") ?? "";
  return pictureOf(
    type.startsWith("image/svg+xml")
      ? new Blob([sizedSvg(await answer.text())], { type })
      : await answer.blob(),
  );
}

/** Loads the picture values of an image of `listing`, and the scene by its address (no picture
 * value starts with a `/`). Each loads once, unless it failed. A picture comes as the server's
 * editor-sized copy: a layer's box is its size on the image, and a new layer takes only the
 * picture's aspect ratio. */
export function pictureLoader(listing?: string, version = 0): LoadImage {
  const loaded = new Map<string, Promise<HTMLImageElement>>();
  return (src) => {
    const known = loaded.get(src);
    if (known) return known;
    const next = loadPicture(
      src.startsWith("/") ? src : layerPictureUrl(src, listing, version, { editor: true }),
    );
    loaded.set(src, next);
    next.catch(() => loaded.delete(src));
    return next;
  };
}

export function usePictureLoader(listing?: string): LoadImage {
  const version = useAssetVersion();
  return useMemo(() => pictureLoader(listing, version), [listing, version]);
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
