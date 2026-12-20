import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useIsPhone } from "../../phone/usePhone";
import { HeadMore } from "./HeadMore";

/** A step back up the trail: a route to link to, or a handler for a back that must save first. */
export type Crumb = { label: ReactNode; title?: string } & (
  { to: string } | { onClick: () => void }
);

/** A page's way back on a phone: a round clear glass ‹ pinned top left over the page, the size
 * of the pinned ⋯ (`PIN_BUTTON`). The chevron is the crumb's own (phone/base.css). */
const PINNED =
  "glass-press phone:phone-pin-left phone:size-[40px] phone:justify-center phone:gap-0 phone:rounded-pill phone:p-0 phone:text-text phone:glass-clear";

/** The one back link: muted text that turns accent on hover; `pinned` for the page's own, which a
 * phone draws as a round ‹ named for where it goes. */
export function BackLink({
  crumb,
  pinned = false,
  className = "",
}: {
  crumb: Crumb;
  pinned?: boolean;
  className?: string;
}) {
  const round = useIsPhone() && pinned;
  const titled = crumb.title === undefined ? {} : { title: crumb.title };
  const named = round ? { "aria-label": roundName(crumb) } : {};
  const label = round ? null : crumb.label;
  const classes = `page-head__crumb ${pinned ? PINNED : ""} ${className}`;
  if ("to" in crumb) {
    return (
      <Link className={classes} to={crumb.to} {...titled} {...named}>
        {label}
      </Link>
    );
  }
  return (
    <button type="button" className={classes} onClick={crumb.onClick} {...titled} {...named}>
      {label}
    </button>
  );
}

/** A round back's name: the crumb's title, else "Back to" where it goes. */
function roundName(crumb: Crumb): string {
  if (crumb.title !== undefined) return crumb.title;
  return typeof crumb.label === "string" ? `Back to ${crumb.label}` : "Back";
}

/** The one page head: the trail back (oldest first), the title (a string becomes the h1), then
 * `badges`, `meta`, `after` and the `actions` at the end of the line. On a phone the nearest
 * crumb is pinned top left, and `more` goes in the "⋯" menu pinned top right. */
export function PageHead({
  crumbs = [],
  title,
  badges,
  meta,
  after,
  actions,
  actionsClassName = "",
  more,
  moreTitle = "Actions",
  className = "",
}: {
  crumbs?: Crumb[];
  title: ReactNode;
  badges?: ReactNode;
  meta?: ReactNode;
  after?: ReactNode;
  actions?: ReactNode;
  actionsClassName?: string;
  more?: ReactNode;
  moreTitle?: string;
  className?: string;
}) {
  const isPhone = useIsPhone();
  return (
    <div className={`page-head ${className}`}>
      {crumbs.map((crumb, at) => {
        const nearest = at === crumbs.length - 1;
        return (
          <Fragment key={at}>
            <BackLink crumb={crumb} pinned={nearest} className={nearest ? "" : "phone:hidden"} />
            <span className="page-head__sep phone:hidden!">/</span>
          </Fragment>
        );
      })}
      {typeof title === "string" ? <h1 className="page-head__title">{title}</h1> : title}
      {badges}
      {isPhone && more !== undefined && more !== null && more !== false && (
        <HeadMore title={moreTitle}>{more}</HeadMore>
      )}
      {meta !== undefined && <span className="page-head__meta">{meta}</span>}
      {after}
      {actions !== undefined && actions !== null && actions !== false && (
        <div className={`page-head__actions ${actionsClassName}`}>{actions}</div>
      )}
    </div>
  );
}
