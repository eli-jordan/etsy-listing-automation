import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useIsPhone } from "../../phone/usePhone";
import { HeadMore } from "./HeadMore";

/** A step back up the trail: a route to link to, or a handler for a back that must save first. */
export type Crumb = { label: ReactNode; title?: string } & (
  { to: string } | { onClick: () => void }
);

/** The one back link: muted text that turns accent on hover. */
export function BackLink({ crumb, className = "" }: { crumb: Crumb; className?: string }) {
  const titled = crumb.title === undefined ? {} : { title: crumb.title };
  if ("to" in crumb) {
    return (
      <Link className={`page-head__crumb ${className}`} to={crumb.to} {...titled}>
        {crumb.label}
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={`page-head__crumb ${className}`}
      onClick={crumb.onClick}
      {...titled}
    >
      {crumb.label}
    </button>
  );
}

/** The one page head: the trail back (oldest first), the title (a string becomes the h1), then
 * `badges`, `meta`, `after` and the `actions` at the end of the line. On a phone `more` goes in
 * the "⋯" sheet, titled `moreTitle`. */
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
      {crumbs.map((crumb, at) => (
        <Fragment key={at}>
          <BackLink crumb={crumb} />
          <span className="page-head__sep">/</span>
        </Fragment>
      ))}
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
