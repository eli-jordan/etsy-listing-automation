import { useCallback } from "react";
import { getPositionedListings } from "../api/calibrator";
import { useResource } from "../hooks/useResource";
import { useIsPhone } from "../phone/usePhone";

export function PositionedListingsNote({
  templateName,
  savedAt,
}: {
  templateName: string;
  savedAt: number | null;
}) {
  const phone = useIsPhone();
  const load = useCallback(
    () => getPositionedListings(templateName).catch(() => []),
    [templateName],
  );
  const listings = useResource(load, { key: templateName, version: savedAt }).data ?? [];

  if (listings.length === 0) return null;
  const count = listings.length;
  const names = listings
    .map(({ listing, placements }) =>
      placements.length ? `${listing} (${placements.join(", ")})` : listing,
    )
    .join(", ");
  const them = count === 1 ? "it" : "them";
  const lead = count === 1 ? "1 listing holds its" : `${count} listings hold their`;
  if (phone) {
    return (
      <details className="app__warn app__positions-note app__positions-note--phone" role="note">
        <summary>{`${lead} own position on this template`}</summary>
        <p>
          {names}. Changing the box does not move {them}; the next plan re-checks {them} against the
          position limits.
        </p>
      </details>
    );
  }
  return (
    <p className="app__warn app__positions-note" role="note">
      {count === 1 ? "1 listing holds its" : `${count} listings hold their`} own position on this
      template: {names}. Changing the box does not move {them}; the next plan re-checks {them}{" "}
      against the position limits.
    </p>
  );
}
