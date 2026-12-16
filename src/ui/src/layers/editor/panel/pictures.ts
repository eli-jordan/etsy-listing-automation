import { createContext, use } from "react";
import { layerPictureUrl } from "../../../api/layerAssets";
import type { LayerContext } from "../../../api/layers";
import { useAssetVersion } from "../assetVersion";

interface PictureData extends LayerContext {
  /** A component's own editor: only pictures every listing has. */
  restricted?: boolean;
  /** The phone: a value that reads listing data shows as it is, and none can be made to. */
  readOnlyReferences?: boolean;
}

export const Pictures = createContext<PictureData>({ context: {} });

/** The address of a small copy of any picture value on the image these `Pictures` are of. */
export function useThumbnailUrl(): (src: string) => string {
  const { listing } = use(Pictures).context;
  const version = useAssetVersion();
  return (src) => layerPictureUrl(src, listing?.name, version, { thumbnail: true });
}
