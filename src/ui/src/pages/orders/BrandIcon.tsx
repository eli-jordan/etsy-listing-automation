import etsy from "./brands/etsy.png";
import printify from "./brands/printify.png";

const ICONS = { etsy, printify };

/** The site's own favicon. Decoration: the words beside it say what it marks. */
export function BrandIcon({ brand }: { brand: keyof typeof ICONS }) {
  return <img className="size-[16px] flex-none rounded-[4px]" src={ICONS[brand]} alt="" />;
}
