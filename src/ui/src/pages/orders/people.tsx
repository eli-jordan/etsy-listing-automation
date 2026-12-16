import { GiftIcon } from "@phosphor-icons/react/dist/csr/Gift";
import { BrandIcon } from "./BrandIcon";
import { buyerName, UNKNOWN, type Recipient } from "./orderText";

export function GiftTag({ recipient }: { recipient: Recipient }) {
  if (!recipient?.gift) return null;
  return (
    <span className="tag tag-accent-2 inline-flex items-center gap-[3px] px-[6px] py-0 align-[2px] text-xs [&_svg]:h-[12px] [&_svg]:w-[12px]">
      <GiftIcon aria-hidden="true" />
      Gift
    </span>
  );
}

const PERSON = "flex items-start gap-[6px] [&>img]:mt-[1px]";

/** The two names on a row of the list, the buyer first: Etsy's favicon for who bought it there,
 * Printify's for who it ships to. */
export function TwoNames({ recipient }: { recipient: Recipient }) {
  if (!recipient) return null;
  return (
    <span className="flex flex-col gap-[3px] text-sm leading-[1.35]">
      <span className={PERSON}>
        <BrandIcon brand="etsy" />
        <span>
          <span className="text-ink-muted">Etsy buyer</span>{" "}
          <b className="font-semibold text-text">{recipient.buyer ?? UNKNOWN}</b>
        </span>
      </span>
      <span className={PERSON}>
        <BrandIcon brand="printify" />
        <span>
          <span className="text-ink-muted">{recipient.gift ? "Gift for" : "Recipient"}</span>{" "}
          <b className="font-semibold text-text">{recipient.name}</b>
        </span>
      </span>
    </span>
  );
}

/** The order's facts about its people: `Buyer`, or `Etsy buyer` and `Recipient` when it ships
 * to someone else. */
export function PeopleFacts({
  recipient,
  buyer,
  placed,
}: {
  recipient: Recipient;
  buyer: string | null;
  placed: string;
}) {
  const when = <span className="text-ink-soft">{`· placed ${placed}`}</span>;
  if (!recipient)
    return (
      <>
        <dt>Buyer</dt>
        <dd>
          {buyerName(buyer)} {when}
        </dd>
      </>
    );
  return (
    <>
      <dt>Etsy buyer</dt>
      <dd>
        {recipient.buyer ?? <span className="text-ink-soft">{UNKNOWN}</span>} {when}
      </dd>
      <dt>Recipient</dt>
      <dd>
        {recipient.name} <GiftTag recipient={recipient} />
      </dd>
    </>
  );
}
