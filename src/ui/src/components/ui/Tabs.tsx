import { type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";

/** One page tab: `label` may carry a count or an icon after the text. */
export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
}

/** The one page-tab style: underlined tabs over a divider, for views that swap the page's main
 * panel. With `idPrefix`, tab `x` is `<prefix>-tab-x` and controls `<prefix>-panel-x`. A strip
 * wider than its row scrolls the chosen tab into view. */
export function Tabs<T extends string>({
  label,
  tabs,
  value,
  onChange,
  idPrefix,
  listRef,
  className = "",
}: {
  label: string;
  tabs: readonly TabItem<T>[];
  value: T;
  onChange: (tab: T) => void;
  idPrefix?: string;
  listRef?: RefObject<HTMLDivElement | null>;
  className?: string;
}) {
  const own = useRef<HTMLDivElement>(null);
  const ref = listRef ?? own;
  useLayoutEffect(() => {
    const list = ref.current;
    const on = list?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (list && on && list.scrollWidth > list.clientWidth)
      list.scrollLeft = on.offsetLeft - list.offsetLeft - 12;
  }, [ref, value]);
  return (
    <div ref={ref} className={`line-tabs ${className}`.trimEnd()} role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={idPrefix === undefined ? undefined : `${idPrefix}-tab-${tab.id}`}
          aria-controls={idPrefix === undefined ? undefined : `${idPrefix}-panel-${tab.id}`}
          aria-selected={tab.id === value}
          className="line-tab"
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
