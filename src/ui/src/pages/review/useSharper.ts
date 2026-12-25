import { useEffect, useState } from "react";

/** The picture at `url` once it can be shown without a gap, and none until then. Off the page, so
 * neither the main button nor what loads ahead waits for it, and let go when it isn't wanted any
 * more. */
export function useSharper(url: string | null): string | null {
  const [come, setCome] = useState<string | null>(null);
  useEffect(() => {
    if (url === null) return;
    const picture = new Image();
    picture.fetchPriority = "low";
    picture.src = url;
    let wanted = true;
    picture.decode().then(
      () => wanted && setCome(url),
      // The one on the page stays.
      () => undefined,
    );
    return () => {
      wanted = false;
      picture.src = "";
      setCome(null);
    };
  }, [url]);
  return come === url ? url : null;
}
