/** The floating New button above the tab bar. Scrolling down, it steps off the rows it would
 * cover (`hidden`, from fabScroll.ts); sideways it keeps clear of the camera island. */
export function Fab({
  label,
  hidden,
  onClick,
}: {
  label: string;
  hidden: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`m-fab fixed right-4 bottom-[calc(var(--phone-tabbar-h)+var(--space-4))] z-50 grid place-items-center size-[56px] [border:0] rounded-pill [background:var(--color-accent)] text-[#fff] text-[30px] font-normal leading-none [box-shadow:0_6px_16px_color-mix(in_srgb,var(--color-text)_25%,transparent),0_1px_3px_color-mix(in_srgb,var(--color-text)_20%,transparent)] cursor-pointer [-webkit-tap-highlight-color:transparent] active:[transform:scale(0.94)] motion-safe:[transition:transform_0.2s_cubic-bezier(0.2,0.8,0.2,1),opacity_0.2s] phone-landscape:right-[max(var(--space-4),env(safe-area-inset-right,0px))] phone-landscape:bottom-[calc(var(--phone-tabbar-h)+var(--space-3))] ${hidden ? "m-fab--hidden opacity-0 [transform:translateY(calc(100%+var(--space-4)))] pointer-events-none" : ""}`}
      aria-label={label}
      onClick={onClick}
    >
      <span aria-hidden="true">+</span>
    </button>
  );
}
