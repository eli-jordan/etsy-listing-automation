import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { ShapesIcon } from "@phosphor-icons/react/dist/csr/Shapes";
import { proto } from "../proto/flags";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { PinterestLogoIcon } from "@phosphor-icons/react/dist/csr/PinterestLogo";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { Menu } from "../components/ui/Menu";
import { useMenuDismiss } from "../hooks/useMenuDismiss";

export function MockupsIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="7.5" y="7.5" width="13.5" height="13.5" rx="2" />
      <path d="M3.5 15.5v-10a2 2 0 0 1 2-2h10" />
    </svg>
  );
}

function WarningDot() {
  return (
    <span
      className="bk-nav-dot h-[8px] w-[8px] rounded-[50%] bg-warning [box-shadow:0_0_0_2px_var(--color-surface)]"
      role="img"
      aria-label="Backups need attention"
    />
  );
}

type Entry = { to: string; label: string; hint: string; icon: ReactNode; dot?: boolean };

/** The phone tab bar's last tab: Pinterest, Mockups, Listing templates and Admin, rarely
 * needed on a phone, in a glass popover above it. */
export function MoreTab({ warning }: { warning: boolean }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const panel = useRef<HTMLDivElement>(null);
  useMenuDismiss(open, panel, close);
  const { pathname } = useLocation();
  const entries: Entry[] = [
    // Pinterest sits here on a phone (interactions, *Where it sits*).
    {
      to: "/pinterest",
      label: "Pinterest",
      hint: "Weekly pins to review",
      icon: <PinterestLogoIcon />,
    },
    { to: "/templates", label: "Mockups", hint: "Mockup templates", icon: <MockupsIcon /> },
    {
      to: "/listing-templates",
      label: "Listing templates",
      hint: "Shared listing setups",
      icon: <StackIcon />,
    },
    ...(proto("more")
      ? [
          {
            to: "/graphic-components",
            label: "Graphic components",
            hint: "Badges and stickers for images",
            icon: <ShapesIcon />,
          },
        ]
      : []),
    {
      to: "/admin",
      label: "Admin",
      hint: warning ? "Backups need attention" : "Shop, AI, backups",
      icon: <GearIcon />,
      dot: warning,
    },
  ];
  const here = entries.some((entry) => pathname.startsWith(entry.to));
  return (
    <>
      <button
        type="button"
        className={here ? "nav-item nav-item--active" : "nav-item"}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <DotsThreeIcon weight="bold" />
        More
        {warning && <WarningDot />}
      </button>
      {open &&
        createPortal(
          <Menu
            menuRef={panel}
            className="more-menu glass fixed right-3 bottom-[calc(var(--phone-tabbar-h)+4px)] z-[90] flex w-[250px] flex-col rounded-[26px] p-[6px] [border:0] [transform-origin:85%_100%] phone-landscape:right-(--phone-pin-right)"
          >
            {entries.map((entry) => (
              <Link
                key={entry.to}
                to={entry.to}
                role="menuitem"
                className={`menu__item relative flex min-h-[54px] items-center gap-3 rounded-[20px] px-3 text-text no-underline active:bg-(--glass-fill-strong) [&_svg]:size-[22px] ${pathname.startsWith(entry.to) ? "bg-(--glass-fill-strong)" : ""}`}
                onClick={close}
              >
                <span className="relative grid flex-none place-items-center [&_.bk-nav-dot]:absolute [&_.bk-nav-dot]:top-[-1px] [&_.bk-nav-dot]:right-[-1px]">
                  {entry.icon}
                  {entry.dot && <WarningDot />}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-base font-semibold">{entry.label}</span>
                  <span className="text-xs text-ink-soft">{entry.hint}</span>
                </span>
              </Link>
            ))}
          </Menu>,
          document.body,
        )}
    </>
  );
}
