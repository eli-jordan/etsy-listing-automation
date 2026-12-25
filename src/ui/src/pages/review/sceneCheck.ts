import type { ReadHow } from "../../api/client";
import { scenePreviewChanged } from "../../api/listings";
import { useData } from "../../shell/query";

/** Whether the scene at `url` was drawn from stale remembered digests, asked once: the review asks
 * about a listing's first image while the one before it is on screen (`useAhead`), so that going
 * to it asks for nothing. */
export const sceneCheckQuery = (url: string, how: ReadHow = {}) => ({
  queryKey: ["scene-check", url],
  queryFn: () => scenePreviewChanged(url, how),
  staleTime: Infinity,
});

/** Where the picture at `url` is now: another address once the server has drawn it anew. */
export const addressNow = (url: string, changed: boolean | undefined) =>
  changed ? `${url}&checked=1` : url;

/** Gives where a picture of the scene at `url` is now, in any size. */
export function useSceneChecked(url: string): (address: string) => string {
  const { data: changed } = useData(sceneCheckQuery(url));
  return (address) => addressNow(address, changed);
}
