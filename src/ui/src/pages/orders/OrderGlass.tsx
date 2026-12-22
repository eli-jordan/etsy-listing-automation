import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { ChatCircleIcon } from "@phosphor-icons/react/dist/csr/ChatCircle";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import type { ReactNode } from "react";
import { useAppConfig } from "../../api/appConfig";
import { isCustomOrder, type OrderPage } from "../../api/orders";
import { HeadMore } from "../../components/ui/HeadMore";
import { GlassDetail, PANEL } from "../../phone/GlassDetail";
import { designShown } from "./mainPictures";
import { etsyConversationUrl, etsyOrderUrl } from "./links";
import { printifyOrderLink } from "./nextPress";
import { ItemPicture } from "./RegularOrder";

const PHOTO = "size-full object-cover";
const ART = "size-[78%] object-contain [filter:drop-shadow(0_12px_24px_rgb(32_30_29/25%))]";
const CHECKER =
  "place-items-center pt-[env(safe-area-inset-top,0px)] [background:repeating-conic-gradient(var(--color-neutral-200)_0_25%,var(--color-neutral-100)_0_50%)_0_0/18px_18px]";

/** The picture across the top: a regular order's item; a custom order's current proof on its
 * mockup, over the bare design on a checkerboard until the mockup has loaded or where there's
 * none. */
function hero(page: OrderPage): { picture: ReactNode; className: string } {
  if (!isCustomOrder(page)) {
    const item = page.follow_up.items[0];
    if (!item) return { picture: null, className: "bg-surface" };
    const picture = (
      <ItemPicture
        listing={item.listing}
        variant={item.variant}
        imageUrl={item.listing_image_url}
        className={PHOTO}
      />
    );
    return { picture, className: "bg-surface" };
  }
  const [shown] = designShown(page).versions;
  if (!shown) return { picture: null, className: "bg-surface" };
  const { mockup, design, thumbnail } = shown;
  const picture = (
    <>
      <img className={ART} src={mockup ? thumbnail : design} alt="" />
      {/* An image keeps its last picture until its next has loaded, so each mockup has its own. */}
      {mockup && <img key={mockup} className={`absolute inset-0 ${PHOTO}`} src={mockup} alt="" />}
    </>
  );
  return { picture, className: `relative ${CHECKER}` };
}

/** ⋯'s links out of the app: the order and its conversation on Etsy, the order in Printify's
 * app. */
function OrderLinks({ page }: { page: OrderPage }) {
  const { simulator } = useAppConfig();
  const thread = page.conversation_id ?? (simulator ? page.receipt : null);
  const printify = page.printify_url && printifyOrderLink(page.printify_url, page.receipt, true);
  return (
    <>
      <a
        className="btn-quiet action-link"
        href={etsyOrderUrl(page.receipt)}
        target="_blank"
        rel="noreferrer"
      >
        <ArrowSquareOutIcon aria-hidden="true" /> Open order on Etsy
      </a>
      {thread !== null && thread !== undefined && (
        <a
          className="btn-quiet action-link"
          href={etsyConversationUrl(thread)}
          target="_blank"
          rel="noreferrer"
        >
          <ChatCircleIcon aria-hidden="true" /> Open conversation on Etsy
        </a>
      )}
      {printify ? (
        <a
          className="btn-quiet action-link"
          href={printify.href}
          target={printify.newTab ? "_blank" : undefined}
          rel="noreferrer"
        >
          <PackageIcon aria-hidden="true" /> Open order on Printify
        </a>
      ) : (
        <button type="button" className="btn-quiet action-link" disabled>
          <PackageIcon aria-hidden="true" /> Not in Printify yet
        </button>
      )}
    </>
  );
}

/** An order on a phone, upright or sideways: its picture under the pinned Back and ⋯, then a
 * sheet with the head, the Next card, the order's parts and the timeline. */
export function OrderGlass({
  page,
  top,
  next,
  left,
  timeline,
}: {
  page: OrderPage;
  top: ReactNode;
  next: ReactNode;
  left: ReactNode;
  timeline: ReactNode;
}) {
  const { picture, className } = hero(page);
  // A regular order's item is the hero already: its card keeps only the caption.
  const parts = isCustomOrder(page) ? "" : "[&_figure>:first-child]:hidden";
  return (
    <GlassDetail hero={picture} heroClassName={className}>
      <HeadMore title={`Order #${page.receipt}`}>
        <OrderLinks page={page} />
      </HeadMore>
      <div className="flex flex-col gap-2">{top}</div>
      <div className="ox-column flex flex-col gap-3">{next}</div>
      <div className={`${PANEL} ox-column ${parts}`}>{left}</div>
      <div className={PANEL}>{timeline}</div>
    </GlassDetail>
  );
}
