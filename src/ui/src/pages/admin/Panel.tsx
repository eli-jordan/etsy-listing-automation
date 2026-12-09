import type { ReactNode, Ref } from "react";

/** A settings card; on a phone it takes the page's width rather than the card's. */
export const PANEL =
  "mb-6 max-w-[860px] rounded-lg bg-surface px-6 pt-4 pb-6 phone:mb-4 phone:rounded-md phone:px-4 phone:pb-[20px]";
export const PANEL_TITLE = "m-0 mb-[4px] text-[20px] phone:text-[19px]";
export const PANEL_LEDE = "m-0 max-w-[60ch] text-[13.5px] text-ink-64";

/** A lookup's status line, with its refresh button at the far end. */
export const DISCOVERY =
  "mb-4 flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-65";
export const MONO = "font-mono text-[12px]";
export const SELECT = "min-h-[34px] w-full min-w-0 px-[10px] py-[5px]";

export function Panel({
  id,
  title,
  lede,
  aside,
  titleRef,
  className = "",
  children,
}: {
  id: string;
  title: ReactNode;
  lede?: ReactNode;
  aside?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <section className={`${PANEL} ${className}`} aria-labelledby={id}>
      <div className="mb-4 flex items-start justify-between gap-4 phone:flex-wrap phone:gap-x-3 phone:gap-y-2">
        <div className="phone:min-w-0 phone:flex-[1_1_260px]">
          <h2 className={PANEL_TITLE} id={id} ref={titleRef} tabIndex={titleRef ? -1 : undefined}>
            {title}
          </h2>
          {lede && <p className={PANEL_LEDE}>{lede}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}
