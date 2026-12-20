// PROTOTYPE (throwaway): the dashboard's entry into the Pinterest pin review. Its own module so
// the dashboard doesn't load the review's pages.
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { Link, useLocation } from "react-router-dom";
import { useIsPhone } from "../../phone/usePhone";
import { FAILED_REASON } from "./data";
import { PinImage } from "./pieces";
import { counts, useProto } from "./store";
import "./pinterestPrototype.css";

/** The dashboard's entry: next week's pins to review, or a pin that needs the seller. */
export function PinterestDashboardCard() {
  const { pins, phase } = useProto();
  const isPhone = useIsPhone();
  const { pathname } = useLocation();
  const c = counts(pins);
  if (phase === "review" && c.pending > 0) {
    return (
      <Link
        className="pp-ready mb-4"
        to={isPhone ? "/pinterest/review" : "/pinterest"}
        state={{ from: pathname === "/" ? "dashboard" : undefined }}
      >
        <span className="pp-ready__fan" aria-hidden="true">
          {pins.slice(0, 4).map((p) => (
            <PinImage key={p.id} pin={p} badge={false} />
          ))}
        </span>
        <span>
          <b className="block text-base">
            {c.pending === 7
              ? "Next week's 7 pins are ready"
              : `${c.pending} of next week's pins left to review`}
          </b>
          <span className="pp-note">
            Mon Dec 28 to Sun Jan 3, 8 pm ET. Nothing posts until you approve it.
          </span>
        </span>
        <span className="btn btn-primary btn-sm flex-none phone:hidden">Review pins</span>
        <CaretRightIcon aria-hidden="true" className="hidden flex-none phone:block" />
      </Link>
    );
  }
  if (c.failed > 0) {
    return (
      <Link className="pp-ready pp-ready--danger mb-4" to="/pinterest">
        <span>
          <b className="block text-base">A pin didn't post</b>
          <span className="pp-note">{FAILED_REASON}</span>
        </span>
        <span className="btn btn-primary btn-sm flex-none phone:hidden">Open pins</span>
        <CaretRightIcon aria-hidden="true" className="hidden flex-none phone:block" />
      </Link>
    );
  }
  return null;
}
