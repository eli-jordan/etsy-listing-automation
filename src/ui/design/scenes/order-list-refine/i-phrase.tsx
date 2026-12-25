import { Chain, Item, People, Picture, RefinedPage, Step, TwoDates } from "./_parts";

export const meta = {
  title: "I · Phrase",
  viewport: "mobile",
  description: "Round 7: the level card with its dates as two phrases, when it ships and by how much it beats the due date, then the due date. Shorter, and names are no longer cut off.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="h olr--i"
      head="aged"
      card={(row) => (
        <>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <strong className="olr-status">{row.label}</strong>
              <Step row={row} />
              <People row={row} />
              <Item row={row} />
            </span>
          </span>
          <Chain row={row} />
          <TwoDates row={row} />
        </>
      )}
    />
  );
}
