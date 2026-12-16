import { GiftIcon } from "@phosphor-icons/react/dist/csr/Gift";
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

/** The two names on a row of the list, the buyer first. */
export function TwoNames({ recipient, after }: { recipient: Recipient; after?: string }) {
  if (!recipient) return null;
  return (
    <>
      <span className="block">
        <span className="text-ink-faint">Etsy buyer</span> {recipient.buyer ?? UNKNOWN}
        {after}
      </span>
      <span className="block">
        <span className="text-ink-faint">Recipient</span> {recipient.name}{" "}
        <GiftTag recipient={recipient} />
      </span>
    </>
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
