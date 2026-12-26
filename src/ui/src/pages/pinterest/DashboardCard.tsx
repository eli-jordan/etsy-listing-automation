// The Dashboard's way into the review (interactions, *Where it sits*): while a pin week is
// ready with pins to review, a card above the listing counts. Lifted from the prototype's
// DashboardCard.tsx; its own module so the Dashboard doesn't load the week's page.
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Link } from "react-router-dom";
import { useData } from "../../shell/query";
import { PinImage } from "./PinImage";
import { toReview, weeksQuery } from "./week";
import "./pinterest.css";

export function PinterestDashboardCard() {
  const week = useData(weeksQuery).data?.find((w) => w.status === "ready");
  const waiting = week ? toReview(week) : 0;
  if (!week || waiting === 0) return null;
  const pins = week.slots.flatMap((s) => (s.pin ? [s.pin] : []));
  return (
    <Link className="pp-ready mb-4" to="/pinterest">
      <span className="pp-ready__fan" aria-hidden="true">
        {pins.slice(0, 4).map((p) => (
          <PinImage key={p.id} pin={p} />
        ))}
      </span>
      <span>
        <b className="block text-base">{`Next week's pins are ready · ${waiting} to review`}</b>
      </span>
      <span className="btn btn-primary btn-sm flex-none phone:hidden">Review pins</span>
      <CaretRightIcon aria-hidden="true" className="hidden flex-none phone:block" />
    </Link>
  );
}
