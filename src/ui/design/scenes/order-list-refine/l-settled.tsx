import type { OrderRow } from "../../../src/api/orders";
import { Chain, Context, DatePair, Item, People, Picture, RefinedPage, TitleRow } from "./_parts";

export const meta = {
  title: "L · Settled (the pick)",
  viewport: "mobile",
  description: "The winning direction, rounds 10 and 11. Names always sit under the title, only lateness is coloured, and a sentence shows only when it adds something.",
};

/** The pick's card, shared with the clickable prototype. */
export const card = (row: OrderRow) => (
  <>
    <span className="olr-top">
      <Picture row={row} />
      <span className="olr-text">
        <TitleRow row={row} />
        <People row={row} />
        <Item row={row} />
        <Context row={row} />
        <DatePair row={row} carrier />
      </span>
    </span>
    <Chain row={row} />
  </>
);

export const LOOK = "h olr--i olr--j olr--k olr--l";

export default function Frame() {
  return <RefinedPage look={LOOK} head="aged" card={card} />;
}
