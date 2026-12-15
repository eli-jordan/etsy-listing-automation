import { createContext } from "react";
import type { LayerContext } from "../../../api/layers";

interface PictureData extends LayerContext {
  /** A component's own editor: only pictures every listing has. */
  restricted?: boolean;
  /** The phone: a value that reads listing data shows as it is, and none can be made to. */
  readOnlyReferences?: boolean;
}

export const Pictures = createContext<PictureData>({
  context: {},
  assets: {},
});
