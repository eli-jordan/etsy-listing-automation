import { fileUrl, SHOP } from "../../api/files";
import { stickerUrl } from "../../api/layerAssets";

export function pictureUrl(
  src: string,
  assets: Readonly<Record<string, string>> = {},
  version = 0,
): string {
  const url =
    stickerUrl(src) ??
    assets[src] ??
    (src.startsWith("common-media/") ? fileUrl("common-media", SHOP, src.slice(13)) : src);
  const separator = url.includes("?") ? "&" : "?";
  return version && src.startsWith("common-media/") ? `${url}${separator}v=${version}` : url;
}
