import type { ReactNode } from "react";
import { Spinner } from "./Spinner";

/** What a list or page shows with nothing in it. With a `title` it is a block (a heading, a
 * muted sentence, an optional action); without one, a single muted line. */
export function EmptyState({
  title,
  action,
  className = "",
  children,
}: {
  title?: ReactNode;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  if (title === undefined) return <p className={`empty-line ${className}`.trimEnd()}>{children}</p>;
  return (
    <div className={`empty-state ${className}`.trimEnd()}>
      <h2 className="empty-state__title">{title}</h2>
      {children !== undefined && <p className="empty-state__body">{children}</p>}
      {action}
    </div>
  );
}

/** The one empty thumbnail: a dashed box where a picture is missing. Its size comes from the
 * thumbnail class passed in `className`. */
export function EmptyThumb({ className = "" }: { className?: string }) {
  return <span className={`thumb-empty ${className}`.trimEnd()} aria-hidden="true" />;
}

/** The one loading line: a spinner and what is loading, announced as status. */
export function LoadingLine({
  className = "",
  children = "Loading\u2026",
}: {
  className?: string;
  children?: ReactNode;
}) {
  return (
    <p className={`loading-line ${className}`.trimEnd()} role="status">
      <Spinner />
      {children}
    </p>
  );
}
