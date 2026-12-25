import { Chain, Dates, Item, Names, Next, Picture, RefinedPage } from "./_parts";

export const meta = {
  title: "C · Banner",
  viewport: "mobile",
  description: "Round 1: a solid colour banner says whose move it is, with the status and the chain on it; the picture and details sit below.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="c"
      card={(row) => (
        <>
          <span className="olr-banner">
            <strong className="olr-status">{row.label}</strong>
            <Chain row={row} />
          </span>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <Names row={row} />
              <Item row={row} />
              <Next row={row} />
            </span>
          </span>
          <Dates row={row} />
        </>
      )}
    />
  );
}
