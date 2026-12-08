// An iPhone Home Screen at true size (390pt wide), with the candidate icon among stand-in
// apps. The stand-ins are plain tiles with generic glyphs, not real apps' artwork.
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
import type { ComponentType, ReactNode } from "react";
import "./_pwa.css";

type Glyph = ComponentType<{ size?: number; weight?: "fill" | "bold" | "regular"; color?: string }>;
type Stand = { label: string; Glyph: Glyph; bg: string };

const ROW_1: Stand[] = [
  { label: "Camera", Glyph: CameraIcon, bg: "#5b5f66" },
  { label: "Photos", Glyph: ImageIcon, bg: "#e8e4dc" },
  { label: "Mail", Glyph: EnvelopeSimpleIcon, bg: "#3d7be0" },
  { label: "Clock", Glyph: ClockIcon, bg: "#1c1c1e" },
];
const ROW_2: Stand[] = [
  { label: "Maps", Glyph: MapTrifoldIcon, bg: "#6fae6a" },
  { label: "Weather", Glyph: CloudSunIcon, bg: "#4a8fd8" },
  { label: "Etsy Seller", Glyph: StorefrontIcon, bg: "#f2f2f2" },
];
const DOCK: Stand[] = [
  { label: "Phone", Glyph: PhoneIcon, bg: "#4cb35d" },
  { label: "Safari", Glyph: CompassIcon, bg: "#f2f2f2" },
  { label: "Messages", Glyph: ChatCircleIcon, bg: "#4cb35d" },
  { label: "Music", Glyph: MusicNoteIcon, bg: "#ea4c61" },
];

function light(bg: string) {
  return bg === "#e8e4dc" || bg === "#f2f2f2";
}

function StandIn({ s, label = true }: { s: Stand; label?: boolean }) {
  return (
    <div className="hs-app">
      <div className="hs-tile" style={{ background: s.bg }}>
        <s.Glyph size={34} weight="fill" color={light(s.bg) ? "#5b5f66" : "#ffffff"} />
      </div>
      {label && <span className="hs-label">{s.label}</span>}
    </div>
  );
}

/** The candidate: its artwork clipped to the iOS icon shape, its name underneath, and an
 * optional badge count. */
export function AppIcon({ icon, name, badge, size = 64 }: { icon: ReactNode; name?: string; badge?: number; size?: number }) {
  return (
    <div className="hs-app" style={{ width: size + 16 }}>
      <div className="hs-tile hs-tile--ours" style={{ width: size, height: size, borderRadius: size * 0.225 }}>
        {icon}
        {badge !== undefined && <span className="hs-badge">{badge}</span>}
      </div>
      {name !== undefined && <span className="hs-label">{name}</span>}
    </div>
  );
}

export function HomeScreen({
  icon,
  name,
  wallpaper = "warm",
  badge = 3,
}: {
  icon: ReactNode;
  name: string;
  wallpaper?: "warm" | "dark";
  badge?: number;
}) {
  return (
    <div className={`hs hs--${wallpaper}`}>
      <div className="hs-status">
        <span className="hs-time">9:41</span>
        <span className="hs-island" />
        <span className="hs-indicators">
          <span className="hs-bars" />
          <span className="hs-battery" />
        </span>
      </div>
      <div className="hs-grid">
        {ROW_1.map((s) => (
          <StandIn key={s.label} s={s} />
        ))}
        {ROW_2.map((s) => (
          <StandIn key={s.label} s={s} />
        ))}
        <AppIcon icon={icon} name={name} badge={badge} />
      </div>
      <div className="hs-search">Search</div>
      <div className="hs-dock">
        {DOCK.map((s) => (
          <StandIn key={s.label} s={s} label={false} />
        ))}
      </div>
    </div>
  );
}
