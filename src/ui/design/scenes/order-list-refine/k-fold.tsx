import { Chain, DatePair, Item, Line, People, Picture, RefinedPage, TitleRow } from "./_parts";

export const meta = {
  title: "K · Fold",
  viewport: "mobile",
  description: "Round 9: the dates move beside the picture and early or late moves up to the title, so the bottom row goes and four whole orders fit the first screen.",
};

export default function Frame() {
  return (
    <RefinedPage
      look="h olr--i olr--j olr--k"
      head="aged"
      card={(row) => (
        <>
          <span className="olr-top">
            <Picture row={row} />
            <span className="olr-text">
              <TitleRow row={row} />
              {!row.ship_by_risk && <Line row={row} />}
              <People row={row} />
              <Item row={row} />
              <DatePair row={row} />
            </span>
          </span>
          <Chain row={row} />
        </>
      )}
    />
  );
}
