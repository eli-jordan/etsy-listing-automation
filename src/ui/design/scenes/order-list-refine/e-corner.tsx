import { Chain, DateLine, Item, Names, Picture, RefinedPage, Says } from "./_parts";

export const meta = {
  title: "E · Corner",
  viewport: "mobile",
  description: "Round 3: the picture sits in the card's corner at twice the size; status, sentence, person and product stack beside it, then the chain, then one line that joins the two dates.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="e"
      head="pair"
      card={(row) => (
        <>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <strong className="olr-status">{row.label}</strong>
              <Says row={row} />
              <Names row={row} />
              <Item row={row} />
            </span>
          </span>
          <Chain row={row} />
          <DateLine row={row} />
        </>
      )}
    />
  );
}
