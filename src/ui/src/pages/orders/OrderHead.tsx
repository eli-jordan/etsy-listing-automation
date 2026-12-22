import { BackLink } from "../../components/ui/PageHead";
import { OpenIn } from "../../components/OpenInMenu";
import { MenuItem, MenuLink } from "../../components/ui/Menu";
import { isCustomOrder, type OrderPage, type Stage } from "../../api/orders";
import { useIsPhone } from "../../phone/usePhone";
import { BrandIcon } from "./BrandIcon";
import { StageChain } from "./StageChain";
import { currentStage } from "./stages";
import { OrderStatusTag } from "./OrderStatusTag";
import { etsyOrderUrl } from "./links";

/** Back to Orders and, on the desktop, where to open the order, over the receipt, its status and
 * what was ordered: every order page's head. */
export function OrderHead({ page }: { page: OrderPage }) {
  const { receipt, tone, label, printify_url: printifyUrl } = page;
  const item = page.follow_up;
  const facts = isCustomOrder(page)
    ? [page.custom.order.listing, page.custom.order.variant.colour, page.custom.order.variant.size]
    : [item.product, item.items[0]?.variant].filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 phone:flex-col phone:items-start phone:gap-[4px] phone-landscape:flex-row phone-landscape:items-baseline phone-landscape:[gap:4px_12px]">
      <BackLink crumb={{ label: "Orders", to: "/orders" }} pinned />
      <div className="ml-auto phone:hidden">
        <OpenIn side="right">
          {(close) => (
            <>
              <MenuLink href={etsyOrderUrl(receipt)} onClick={close}>
                <BrandIcon brand="etsy" /> Etsy
              </MenuLink>
              {printifyUrl ? (
                <MenuLink href={printifyUrl} onClick={close}>
                  <BrandIcon brand="printify" /> Printify
                </MenuLink>
              ) : (
                <MenuItem disabled onClick={close}>
                  <BrandIcon brand="printify" /> Not in Printify yet
                </MenuItem>
              )}
            </>
          )}
        </OpenIn>
      </div>
      <div className="page-head m-0 basis-full flex-wrap items-center gap-y-[4px] p-0 [border:0] phone:items-baseline phone:gap-2">
        <h1 className="page-head__title text-xl [font-variant-numeric:tabular-nums] phone:text-lg phone-landscape:text-lg">
          #{receipt}
        </h1>
        <OrderStatusTag tone={tone} label={label} />
        <span className="page-head__meta">{facts.join(" · ")}</span>
      </div>
    </div>
  );
}

/** The order page's stages across the top; a phone, with no room for the names, says which
 * step the order is at under the chain. Not the stage's name: that names the step still to
 * come ("Shipped" for an order not shipped yet), and the status above says where it stands. */
export function OrderStages({ stages, waiting }: { stages: Stage[]; waiting: boolean }) {
  const phone = useIsPhone();
  const at = currentStage(stages);
  return (
    <>
      <StageChain stages={stages} waiting={waiting} size="page" />
      {phone && (
        <div className="text-sm text-ink-muted">{`Step ${at + 1} of ${stages.length}`}</div>
      )}
    </>
  );
}
