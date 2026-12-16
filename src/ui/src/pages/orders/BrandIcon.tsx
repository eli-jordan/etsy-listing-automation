import etsy from "./brands/etsy.png";
import printify from "./brands/printify.png";

const ICONS = { etsy, printify };

/** The site's own favicon. Decoration: the words beside it say what it marks. */
export function BrandIcon({
  brand,
  large = false,
}: {
  brand: keyof typeof ICONS;
  large?: boolean;
}) {
  const size = large ? "size-[34px] rounded-[8px]" : "size-[16px] rounded-[4px]";
  return <img className={`flex-none ${size}`} src={ICONS[brand]} alt="" />;
}
