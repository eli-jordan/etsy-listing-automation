import { proto } from "../../proto/flags";
import { BrandIcon } from "./BrandIcon";
import { UNKNOWN, type People } from "./orderText";

/** The two names on a row of the list, the buyer first: Etsy's favicon for who bought it there,
 * Printify's for who it ships to. */
export function TwoNames({ people }: { people: People }) {
  return (
    <span className="flex flex-col gap-[3px] text-sm leading-[1.35]">
      <Name brand="etsy" is="Etsy buyer" name={people.buyer} />
      {!(proto("noise") && !people.recipient) && (
        <Name brand="printify" is="Recipient" name={people.recipient} />
      )}
    </span>
  );
}

function Name({
  brand,
  is,
  name,
}: {
  brand: "etsy" | "printify";
  is: string;
  name: string | null;
}) {
  return (
    <span className="flex items-start gap-[6px] [&>img]:mt-[1px]">
      <BrandIcon brand={brand} />
      <span>
        <span className="text-ink-muted">{is}</span>{" "}
        {name ? (
          <b className="font-semibold text-text">{name}</b>
        ) : (
          <span className="text-ink-soft">{UNKNOWN}</span>
        )}
      </span>
    </span>
  );
}
