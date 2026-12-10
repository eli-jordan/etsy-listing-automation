import type { ReactNode } from "react";

/** The one error line: small danger text, announced when it appears. `inline` renders a span for
 * use inside a row or a label; `className` is for layout only. */
export function ErrorText({
  inline = false,
  className = "",
  children,
}: {
  inline?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const Tag = inline ? "span" : "p";
  return (
    <Tag className={`m-0 text-sm text-danger-700 ${className}`.trimEnd()} role="alert">
      {children}
    </Tag>
  );
}
