import { useState } from "react";
import { createPortal } from "react-dom";
import type { CustomOrderPage } from "../../api/orders";
import { Lightbox, type LightboxItem } from "../../components/Lightbox";
import type { ShownVersion } from "./mainPictures";
import { mockupOf, versionFile } from "./versionUrls";

export type VersionPicture = "design" | "mockup";

/** A version's design, then its mockup, full size. `first` is the one it opens at. */
export function VersionLightbox({
  page,
  shown: { version, design, mockup },
  first,
  onClose,
}: {
  page: CustomOrderPage;
  shown: ShownVersion;
  first: VersionPicture;
  onClose: () => void;
}) {
  const { order, presentation } = page.custom;
  const label = presentation.version_labels[version.id] ?? version.id;
  const items: LightboxItem[] = [
    {
      id: "design",
      label: `${label} · design`,
      url: design,
      fullUrl: versionFile(order, version),
      placeholderUrl: versionFile(order, version, "thumbnail"),
      transparent: true,
    },
  ];
  if (mockup)
    items.push({
      id: "mockup",
      label: `${label} · ${order.variant.colour} mockup`,
      url: mockup,
      fullUrl: mockupOf(page, version, "full") ?? mockup,
    });
  const [index, setIndex] = useState(first === "mockup" && mockup ? 1 : 0);
  const [actualSize, setActualSize] = useState(false);
  return createPortal(
    <Lightbox
      items={items}
      index={index}
      actualSize={actualSize}
      onActualSizeChange={setActualSize}
      onIndexChange={setIndex}
      onClose={onClose}
    />,
    document.body,
  );
}
