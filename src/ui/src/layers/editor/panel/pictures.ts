import { createContext } from "react";
import type { LayerContext } from "../../../api/layers";

export const Pictures = createContext<LayerContext>({ context: {}, assets: {} });
