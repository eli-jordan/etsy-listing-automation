import { Chain, Dates, Item, Margin, Names, Next, Picture, RefinedPage } from "./_parts";

export const meta = {
  title: "D · Wash",
  viewport: "mobile",
  description: "Round 2: A's order with C's colour as a soft wash. Status and margin head the card, then the Next sentence beside the picture, the full-width chain and one line of dates.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="d"
      head="title"
      card={(row) => (
        <>
          <span className="olr-line">
            <strong className="olr-status">{row.label}</strong>
            <Margin row={row} />
          </span>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <Next row={row} carried />
              <Names row={row} />
              <Item row={row} />
            </span>
          </span>
          <Chain row={row} />
          <Dates row={row} margin={false} />
        </>
      )}
    />
  );
}
