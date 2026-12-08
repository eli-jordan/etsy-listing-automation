import { CameraIcon } from "@phosphor-icons/react/dist/csr/Camera";
import { ChatCircleIcon } from "@phosphor-icons/react/dist/csr/ChatCircle";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { CloudSunIcon } from "@phosphor-icons/react/dist/csr/CloudSun";
import { CompassIcon } from "@phosphor-icons/react/dist/csr/Compass";
import { EnvelopeSimpleIcon } from "@phosphor-icons/react/dist/csr/EnvelopeSimple";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { MapTrifoldIcon } from "@phosphor-icons/react/dist/csr/MapTrifold";
import { MusicNoteIcon } from "@phosphor-icons/react/dist/csr/MusicNote";
import { PhoneIcon } from "@phosphor-icons/react/dist/csr/Phone";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import type { ComponentType } from "react";
import { appIcon, StatusBar } from "./_parts";

export const meta = {
  title: "Home Screen badge",
  viewport: "mobile",
  description:
    "The Listings icon counts orders that need you, muted kinds included. Pushes and opening the app keep it current. Tap it to open the app.",
};

type Glyph = ComponentType<{ size?: number; weight?: "fill"; color?: string }>;
type Stand = [string, Glyph, string];

/* Stand-in apps: plain tiles with generic glyphs, not real apps' artwork. */
const APPS: Stand[] = [
  ["Camera", CameraIcon, "#5b5f66"],
  ["Photos", ImageIcon, "#e8e4dc"],
  ["Mail", EnvelopeSimpleIcon, "#3d7be0"],
  ["Clock", ClockIcon, "#1c1c1e"],
  ["Maps", MapTrifoldIcon, "#6fae6a"],
  ["Weather", CloudSunIcon, "#4a8fd8"],
  ["Etsy Seller", StorefrontIcon, "#f2f2f2"],
];
const DOCK: Stand[] = [
  ["Phone", PhoneIcon, "#4cb35d"],
  ["Safari", CompassIcon, "#f2f2f2"],
  ["Messages", ChatCircleIcon, "#4cb35d"],
  ["Music", MusicNoteIcon, "#ea4c61"],
];

function StandIn({ app: [label, Glyph, bg], named = true }: { app: Stand; named?: boolean }) {
  const light = bg === "#e8e4dc" || bg === "#f2f2f2";
  return (
    <div className="ios-app">
      <div className="ios-tile" style={{ background: bg }}>
        <Glyph size={34} weight="fill" color={light ? "#5b5f66" : "#ffffff"} />
      </div>
      {named && <span className="ios-label">{label}</span>}
    </div>
  );
}

export default function Frame() {
  return (
    <div className="ios ios--wallpaper">
      <StatusBar time="10:02" />
      <div className="ios-grid">
        {APPS.map((app) => (
          <StandIn key={app[0]} app={app} />
        ))}
        <div className="ios-app">
          <div className="ios-tile ios-tile--ours" data-goto="push-notifications/dashboard">
            <img src={appIcon} alt="" />
            <span className="ios-badge" aria-label="4 orders need you">
              4
            </span>
          </div>
          <span className="ios-label">Listings</span>
        </div>
      </div>
      <div className="ios-search">Search</div>
      <div className="ios-dock">
        {DOCK.map((app) => (
          <StandIn key={app[0]} app={app} named={false} />
        ))}
      </div>
    </div>
  );
}
