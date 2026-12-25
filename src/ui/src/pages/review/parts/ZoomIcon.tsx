import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassMinus";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";

/** What a press on the zoom does next. */
export function ZoomIcon({ zoomed }: { zoomed: boolean }) {
  const Icon = zoomed ? MagnifyingGlassMinusIcon : MagnifyingGlassPlusIcon;
  return <Icon weight="bold" aria-hidden="true" />;
}
