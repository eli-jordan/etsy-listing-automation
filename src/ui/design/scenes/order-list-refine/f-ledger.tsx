import { Chain, Does, Item, People, Picture, RefinedPage, ShipLine } from "./_parts";

export const meta = {
  title: "F · Ledger",
  viewport: "mobile",
  description: "Round 4: the corner card made shorter and quieter. Ships is always on the left and Due on the right, only trouble is tinted, and the site icons show only when they tell two people apart.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="f"
      head="quiet"
      card={(row) => (
        <>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <strong className="olr-status">{row.label}</strong>
              <Does row={row} />
              <People row={row} />
              <Item row={row} />
            </span>
          </span>
          <Chain row={row} />
          <ShipLine row={row} />
        </>
      )}
    />
  );
}
