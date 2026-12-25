import { Chain, Dates, Item, Names, Next, Picture, RefinedPage } from "./_parts";

export const meta = {
  title: "B · Portrait",
  viewport: "mobile",
  description: "Round 1: the picture fills the card's left side from edge to edge, everything else stacks beside it.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="b"
      card={(row) => (
        <>
          <Picture row={row} />
          <span className="olr-text">
            <strong className="olr-status">{row.label}</strong>
            <Next row={row} />
            <Names row={row} />
            <Item row={row} />
            <Chain row={row} />
            <Dates row={row} />
          </span>
        </>
      )}
    />
  );
}
