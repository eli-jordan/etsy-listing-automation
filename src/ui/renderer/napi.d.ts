// The part of @napi-rs/canvas the renderer uses. The package is installed only beside the built
// bundle (`etsy-listings setup`), never in src/ui, so its own types aren't available here.
declare module "@napi-rs/canvas" {
  import type { Drawable } from "../src/layers/core/build";
  export const GlobalFonts: { registerFromPath(file: string, family: string): boolean };
  export function loadImage(source: Buffer | string): Promise<Drawable>;
}
