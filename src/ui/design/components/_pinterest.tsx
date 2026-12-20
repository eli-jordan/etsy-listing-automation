// Shared pieces of the Pinterest pin prototypes (board `pinterest-pins`): the phone page a
// pin screen sits in, the 2:3 pin image, the tags, the facts a pin card shows and the
// variant picker. Each direction composes these differently.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/csr/DotsThree";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PushPinIcon } from "@phosphor-icons/react/dist/csr/PushPin";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { PackageIcon } from "@phosphor-icons/react/dist/csr/Package";
import { PinterestLogoIcon } from "@phosphor-icons/react/dist/csr/PinterestLogo";
import { ReceiptIcon } from "@phosphor-icons/react/dist/csr/Receipt";
import { StackIcon } from "@phosphor-icons/react/dist/csr/Stack";
import type { ReactNode } from "react";
import { ShellSidebar } from "../../src/shell/ShellSidebar";
import "../../src/phone/index.css";
import appIcon from "../../public/apple-touch-icon.png";
import "../scenes/push-notifications/_ios.css";
import "./_pinterest.css";
import { logo, type Pin, type PinStatus, type PinType, REASON_LABEL, TYPE_LABEL } from "./_pinterestData";

/** A page below a section, as the phone app shows it: no tab bar, Back pinned top left,
 * an optional ⋯ top right, and an optional bar fixed to the bottom. */
export function PhonePage({
  back,
  backGoto,
  more = false,
  bar,
  flush = false,
  children,
}: {
  back: string;
  backGoto?: string;
  more?: boolean;
  bar?: ReactNode;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="shell shell--detail pp-shell">
      <main className={flush ? "shell__main pp-main pp-main--flush" : "shell__main pp-main"}>
        <button type="button" className="pp-pinned pp-pinned--left" data-goto={backGoto}>
          <ArrowLeftIcon aria-hidden="true" />
          {back}
        </button>
        {more && (
          <button type="button" className="pp-pinned pp-pinned--right" aria-label="More">
            <DotsThreeIcon weight="bold" aria-hidden="true" />
          </button>
        )}
        {children}
      </main>
      {bar}
    </div>
  );
}

/** The glass bar fixed to the bottom of a phone page. */
export function GlassBar({ children }: { children: ReactNode }) {
  return <div className="pp-bar">{children}</div>;
}

const TYPE_ICON: Record<PinType, ReactNode> = {
  app: <PushPinIcon weight="fill" aria-hidden="true" />,
  scene: <SparkleIcon weight="fill" aria-hidden="true" />,
  video: <PlayIcon weight="fill" aria-hidden="true" />,
};

/** The pin as Pinterest will show it: full-bleed 2:3 photo, the shop logo top left, and with
 * `strip` one bottom line of five words or fewer. A video carries its play badge. */
export function PinImage({
  pin,
  strip = false,
  badge = true,
  className,
}: {
  pin: Pick<Pin, "image" | "type" | "strip" | "listing">;
  strip?: boolean;
  badge?: boolean;
  className?: string;
}) {
  return (
    <figure className={["pp-img", className].filter(Boolean).join(" ")}>
      <img className="pp-img__photo" src={pin.image} alt={`${pin.listing} pin`} />
      <img className="pp-img__logo" src={logo} alt="" />
      {badge && pin.type === "video" && (
        <span className="pp-img__video">
          <PlayIcon weight="fill" aria-hidden="true" />
          0:15
        </span>
      )}
      {strip && <figcaption className="pp-img__strip">{pin.strip}</figcaption>}
    </figure>
  );
}

export function TypeTag({ type }: { type: PinType }) {
  return (
    <span className={`pp-type pp-type--${type}`}>
      {TYPE_ICON[type]}
      {TYPE_LABEL[type]}
    </span>
  );
}

export function ReasonTag({ pin }: { pin: Pick<Pin, "reason" | "why"> }) {
  return (
    <span className={pin.reason === "seasonal" ? "tag tag-accent" : pin.reason === "new" ? "tag tag-accent-2" : "tag tag-neutral"}>
      {REASON_LABEL[pin.reason]}
    </span>
  );
}

const STATUS: Record<PinStatus, [string, string, ReactNode]> = {
  pending: ["To review", "tag tag-warn", null],
  approved: ["Approved", "tag tag-accent-2", <CheckIcon key="i" weight="bold" aria-hidden="true" />],
  skipped: ["Skipped", "tag tag-neutral", null],
  scheduled: ["Scheduled", "tag tag-neutral", <ClockIcon key="i" weight="bold" aria-hidden="true" />],
  posted: ["Posted", "tag tag-accent-2", <CheckIcon key="i" weight="bold" aria-hidden="true" />],
  failed: ["Failed", "tag tag-dirty", <WarningCircleIcon key="i" weight="bold" aria-hidden="true" />],
};

export function StatusTag({ status }: { status: PinStatus }) {
  const [label, cls, icon] = STATUS[status];
  return (
    <span className={cls}>
      {icon}
      {label}
    </span>
  );
}

/** The three facts every pin carries: the listing it links to, the board, and when. */
export function PinFacts({ pin, compact = false }: { pin: Pin; compact?: boolean }) {
  return (
    <dl className={compact ? "pp-facts pp-facts--compact" : "pp-facts"}>
      <div>
        <dt>
          <StorefrontIcon aria-hidden="true" />
          Links to
        </dt>
        <dd>
          {pin.listing}
          {!compact && <span className="pp-facts__why">{pin.why}</span>}
        </dd>
      </div>
      <div>
        <dt>
          <PushPinIcon aria-hidden="true" />
          Board
        </dt>
        <dd>{pin.board}</dd>
      </div>
      <div>
        <dt>
          <CalendarBlankIcon aria-hidden="true" />
          Posts
        </dt>
        <dd>
          {pin.day} {pin.date}, {pin.time}
        </dd>
      </div>
    </dl>
  );
}

/** The 3–5 title and description variants the SEO skill wrote; one is picked. */
export function Variants({ pin, pick = pin.pick }: { pin: Pin; pick?: number }) {
  return (
    <fieldset className="pp-variants">
      <legend className="pp-label">
        Title and description · {pin.titles.length} versions
      </legend>
      {pin.titles.map((title, i) => (
        <label key={title} className={i === pick ? "pp-variant is-on" : "pp-variant"}>
          <input type="radio" name={`variant-${pin.id}`} defaultChecked={i === pick} />
          <span className="pp-variant__text">
            <span className="pp-variant__title">{title}</span>
            {i === pick && <span className="pp-variant__desc">{pin.descriptions[i]}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** Photo only (the research default) or with the one bottom line. */
export function StripToggle({ on = false, goto }: { on?: boolean; goto?: string }) {
  return (
    <div className="seg pp-seg" role="group" aria-label="Pin layout">
      <button type="button" className={on ? "seg-opt" : "seg-opt seg-opt--on"} data-goto={on ? goto : undefined}>
        Photo only
      </button>
      <button type="button" className={on ? "seg-opt seg-opt--on" : "seg-opt"} data-goto={on ? undefined : goto}>
        With bottom line
      </button>
    </div>
  );
}

/** Seven days as dots: what each slot holds and how far the review is. */
export function WeekDots({ pins, current }: { pins: Pin[]; current?: string }) {
  return (
    <ol className="pp-dots" aria-label="This week's pins">
      {pins.map((p) => (
        <li key={p.id} className={`pp-dot pp-dot--${p.status}${p.id === current ? " is-current" : ""}`}>
          <span className="pp-dot__day">{p.day.slice(0, 1)}</span>
          <span className="pp-dot__mark" aria-label={`${p.day}: ${STATUS[p.status][0]}`} />
        </li>
      ))}
    </ol>
  );
}

function StatusBar({ time }: { time: string }) {
  return (
    <div className="ios-status">
      <span className="ios-status__time">{time}</span>
      <span className="ios-status__island" />
      <span className="ios-status__icons">
        <span className="ios-bars" />
        <span className="ios-battery" />
      </span>
    </div>
  );
}

/** A notification as iOS draws it: the app icon, the app name, when, a bold title and the body. */
function Banner({ title, body, when, goto }: { title: string; body: string; when: string; goto?: string }) {
  return (
    <div className="ios-note" data-goto={goto} role={goto ? "button" : undefined} tabIndex={goto ? 0 : undefined}>
      <img className="ios-note__icon" src={appIcon} alt="" />
      <div className="ios-note__text">
        <div className="ios-note__top">
          <span className="ios-note__title">{title}</span>
          <span className="ios-note__when">{when}</span>
        </div>
        <p className="ios-note__body">{body}</p>
      </div>
    </div>
  );
}

/** The Saturday push on the lock screen, opening the review of `goto`. */
export function LockScreenPush({ goto }: { goto: string }) {
  return (
    <div className="ios ios--wallpaper">
      <StatusBar time="9:14" />
      <div className="ios-lock__date">Saturday, December 26</div>
      <div className="ios-lock__clock">9:14</div>
      <div className="ios-lock__stack">
        <Banner
          title="Next week's 7 pins are ready"
          body="Mon Dec 28 to Sun Jan 3, 8 pm ET. Nothing posts until you approve it."
          when="now"
          goto={goto}
        />
        <div className="ios-lock__group">Yesterday</div>
        <Banner title="2 orders need you" body="Priya's proof and Tom's shipped note" when="18:02" />
      </div>
      <span className="ios-lock__bar" />
    </div>
  );
}

/** "4 app-made · 2 AI scenes · 1 video" as the week's mix line. */
export function MixLine({ pins }: { pins: Pin[] }) {
  const n = (t: PinType) => pins.filter((p) => p.type === t).length;
  return (
    <p className="pp-mix">
      <span>
        {TYPE_ICON.app}
        {n("app")} app-made
      </span>
      <span>
        {TYPE_ICON.scene}
        {n("scene")} AI scenes
      </span>
      <span>
        {TYPE_ICON.video}
        {n("video")} video
      </span>
    </p>
  );
}

/* ——— Desktop ——— */

function NavSvg({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

/** The desktop app: the real sidebar with a Pinterest page added under Orders, then the page. */
export function DesktopApp({ children }: { children: ReactNode }) {
  return (
    <div className="shell pp-desk">
      <ShellSidebar
        shopName="Naturally Inked Studio"
        footer={
          <span className="nav-item">
            <GearIcon size={18} />
            Admin
          </span>
        }
      >
        <nav className="sidebar__nav">
          <span className="nav-item">
            <NavSvg>
              <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
              <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
              <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
              <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
            </NavSvg>
            Dashboard
          </span>
          <span className="nav-item">
            <NavSvg>
              <line x1="8.5" y1="6" x2="20" y2="6" />
              <line x1="8.5" y1="12" x2="20" y2="12" />
              <line x1="8.5" y1="18" x2="20" y2="18" />
              <circle cx="4.5" cy="6" r="1.1" fill="currentColor" stroke="none" />
              <circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
              <circle cx="4.5" cy="18" r="1.1" fill="currentColor" stroke="none" />
            </NavSvg>
            Listings
          </span>
          <span className="nav-item">
            <ReceiptIcon />
            Orders
          </span>
          <span className="nav-item nav-item--active" aria-current="page">
            <PinterestLogoIcon />
            Pinterest
          </span>
          <span className="nav-item">
            <PackageIcon />
            Batches
          </span>
          <span className="nav-item">
            <StackIcon />
            Templates
          </span>
        </nav>
      </ShellSidebar>
      <main className="shell__main pp-desk__main">{children}</main>
    </div>
  );
}
