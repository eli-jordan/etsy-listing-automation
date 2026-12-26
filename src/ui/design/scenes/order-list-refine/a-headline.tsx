import { Chain, Dates, Item, Names, Next, Picture, RefinedPage } from "./_parts";

export const meta = {
  title: "A · Headline",
  viewport: "mobile",
  description: "Round 1: a white card led by a big picture and the status as its headline, the chain across the full width, the dates in a footer.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="a"
      card={(row) => (
        <>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <strong className="olr-status">{row.label}</strong>
              <Names row={row} />
              <Item row={row} />
            </span>
          </span>
          <Next row={row} />
          <Chain row={row} />
          <Dates row={row} />
        </>
      )}
    />
  );
}
