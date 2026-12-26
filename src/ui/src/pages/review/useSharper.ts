import { useEffect, useState } from "react";

/** An image passed by with a held key isn't looked at, and the server draws what it is asked for. */
const LINGER_MS = 150;

/** The picture at `url` once it can be shown without a gap, and none until then. Off the page, so
 * neither the main button nor what loads ahead waits for it, and let go when it isn't wanted any
 * more. */
export function useSharper(url: string | null): string | null {
  const [come, setCome] = useState<string | null>(null);
  useEffect(() => {
    if (url === null) return;
    const picture = new Image();
    picture.fetchPriority = "low";
    let wanted = true;
    const timer = setTimeout(() => {
      picture.src = url;
      picture.decode().then(
        () => wanted && setCome(url),
        // The one on the page stays.
        () => undefined,
      );
    }, LINGER_MS);
    return () => {
      wanted = false;
      clearTimeout(timer);
      picture.src = "";
      setCome(null);
    };
  }, [url]);
  return come === url ? url : null;
}
