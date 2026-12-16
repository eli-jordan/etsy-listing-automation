import { BrandIcon } from "./BrandIcon";
import { UNKNOWN, type Recipient } from "./orderText";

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
