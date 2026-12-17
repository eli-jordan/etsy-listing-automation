import { type MockupPreviewScale, mockupPreviewUrl, orderDesign } from "../../api/mockupPreviews";
import { orderImageUrl, type CustomOrderPage, type OrderVersion } from "../../api/orders";

export type Order = CustomOrderPage["custom"]["order"];

export function versionFile(
  order: Order,
  version: OrderVersion,
  size: "file" | "thumbnail" | "editor" = "file",
) {
  return orderImageUrl(
    order.receipt,
    `versions/${version.id}.png`,
    size,
    size === "file" ? undefined : version.made_at,
  );
}

/** The version on the order's proof mockup in the ordered colour; none until the order or its
 * listing has a mockup. Defaults to the lighter `"editor"` WebP for stage/lightbox review. */
export function mockupOf(
  page: CustomOrderPage,
  version: OrderVersion,
  scale: MockupPreviewScale = "editor",
): string | null {
  const { order } = page.custom;
  const choice = order.mockup ?? page.custom.listing_mockup;
  return choice
    ? mockupPreviewUrl(
        orderDesign(order.receipt, `versions/${version.id}.png`),
        choice.template,
        page.custom.colour_slug,
        choice.position ?? null,
        { scale, version: version.made_at },
      )
    : null;
}
