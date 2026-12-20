import type { ReactNode } from "react";
import { PhoneAddressProvider, usePhoneEditorAddress } from "../pages/editor/phone/phoneAddress";
import type { MediaEntry } from "../types";

/** A saved listing's phone address under `children`, as the editor's shell gives it: image pages
 * at addresses of their own. */
export function WithPhoneAddress({
  media,
  children,
}: {
  media: readonly MediaEntry[];
  children: ReactNode;
}) {
  const address = usePhoneEditorAddress({ media, items: [], images: true, flush: () => undefined });
  return <PhoneAddressProvider value={address}>{children}</PhoneAddressProvider>;
}
