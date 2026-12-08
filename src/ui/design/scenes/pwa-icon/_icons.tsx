// The Home Screen icon directions. Each icon is full-bleed artwork on a 120 x 120 square:
// iOS masks it into its own rounded shape, so nothing important sits in the corners.
// The colours are the app's palette (src/index.css) spelled as literals, because these
// are exported to PNG files, not styled by the page.
import { useId, type ReactNode } from "react";
// Kittl generations (GPT Image 2.5 Flare-HQ, 2026-12-08) at 512px; the 1024px originals stay in Kittl.
import dropPng from "../../assets/pwa-icon/drop.png";
import inkwellPng from "../../assets/pwa-icon/inkwell.png";
import leafPng from "../../assets/pwa-icon/leaf.png";
import monogramPng from "../../assets/pwa-icon/monogram.png";
import squeegeePng from "../../assets/pwa-icon/squeegee.png";
import stampPng from "../../assets/pwa-icon/stamp.png";

export const PAPER = "#f5ead8";
export const OAT = "#ebddc5";
export const INK = "#201e1d";
export const CLAY = "#c67139";
export const CLAY_DEEP = "#9a4f22";
export const CLAY_LIGHT = "#e9a46b";
export const SAGE = "#7a8a5e";

// The sidebar's shirt, on a 24 x 24 grid (ShellSidebar.tsx).
const SHIRT = "M8 3 L6 6 L4 8 L5 11 L8 10 L8 20 L16 20 L16 10 L19 11 L20 8 L18 6 L16 3 Q14 5 12 5 Q10 5 8 3 Z";

/** A printed-paper grain over the whole icon: the craft texture, kept faint. */
function Grain({ id, strength = 0.16 }: { id: string; strength?: number }) {
  return (
    <>
      <filter id={id} x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" />
        <feColorMatrix type="matrix" values={`0 0 0 0 0.12  0 0 0 0 0.1  0 0 0 0 0.08  0 0 0 ${strength} 0`} />
        <feComposite in2="SourceGraphic" operator="in" />
      </filter>
      <rect width="120" height="120" filter={`url(#${id})`} />
    </>
  );
}

function Svg({ size, title, children }: { size: number; title: string; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={title} style={{ display: "block" }}>
      {children}
    </svg>
  );
}

/** A · Inked: a heavy "i" whose dot is a drop of ink. */
function InkedIcon({ size }: { size: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <Svg size={size} title="Inked icon">
      <defs>
        <radialGradient id={`${id}g`} cx="30%" cy="22%" r="95%">
          <stop offset="0" stopColor="#d4804a" />
          <stop offset="1" stopColor={CLAY_DEEP} />
        </radialGradient>
      </defs>
      <rect width="120" height="120" fill={`url(#${id}g)`} />
      {/* the stem, with a flared foot and a left-hand top serif */}
      <path d="M47 52 H70 V88 Q70 92 74 92 H78 V100 H42 V92 H46 Q50 92 50 88 V61 Q50 59 47 59 Z" fill={PAPER} />
      {/* the dot: a falling drop */}
      <path d="M60 13 C60 13 46.5 29 46.5 37.5 A13.5 13.5 0 0 0 73.5 37.5 C73.5 29 60 13 60 13 Z" fill={INK} />
      <ellipse cx="55.5" cy="38" rx="2.6" ry="4.2" fill={PAPER} opacity="0.35" />
      <Grain id={`${id}n`} />
    </Svg>
  );
}

/** B · Inkwell: a drop of clay ink with the shop's shirt left unprinted inside it. */
function InkwellIcon({ size }: { size: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <Svg size={size} title="Inkwell icon">
      <rect width="120" height="120" fill={PAPER} />
      <path d="M60 8 C60 8 23 51 23 75 A37 37 0 0 0 97 75 C97 51 60 8 60 8 Z" fill={CLAY} />
      <path d="M60 8 C60 8 23 51 23 75 A37 37 0 0 0 31 98 C29 92 28 86 28 80 C28 57 60 14 60 14 Z" fill={CLAY_DEEP} opacity="0.35" />
      <path d={SHIRT} transform="translate(37.2 55) scale(1.9)" fill={PAPER} stroke={PAPER} strokeWidth="0.6" strokeLinejoin="round" />
      <Grain id={`${id}n`} strength={0.2} />
    </Svg>
  );
}

/** C · Backroom: a door left ajar, clay light spilling out, a shirt on the rail inside. */
function BackroomIcon({ size }: { size: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <Svg size={size} title="Backroom icon">
      <defs>
        <linearGradient id={`${id}l`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={CLAY_LIGHT} />
          <stop offset="1" stopColor={CLAY} />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={CLAY} stopOpacity="0.55" />
          <stop offset="1" stopColor={CLAY} stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="120" height="120" fill={INK} />
      {/* light on the floor */}
      <path d="M36 92 H84 L112 120 H8 Z" fill={`url(#${id}s)`} />
      {/* the lit doorway */}
      <rect x="36" y="20" width="48" height="72" rx="2" fill={`url(#${id}l)`} />
      {/* a shirt hanging inside */}
      <line x1="52" y1="34" x2="80" y2="34" stroke={INK} strokeWidth="2" opacity="0.5" />
      <path d={SHIRT} transform="translate(53.5 33) scale(1.2)" fill={PAPER} />
      {/* the door leaf, swung in towards us */}
      <path d="M36 20 L54 26 V86 L36 92 Z" fill="#3a2a20" />
      <circle cx="50" cy="58" r="1.8" fill={CLAY_LIGHT} />
      <Grain id={`${id}n`} strength={0.22} />
    </Svg>
  );
}

/** D · Listings: today's mark made bolder, with a swing tag on the hem. */
function ListingsIcon({ size }: { size: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <Svg size={size} title="Listings icon">
      <rect width="120" height="120" fill={CLAY} />
      <path d={SHIRT} transform="translate(14 8) scale(3.85)" fill={PAPER} stroke={PAPER} strokeWidth="0.9" strokeLinejoin="round" />
      {/* swing tag on a string from the hem */}
      <path d="M68 84 Q76 86 79 92" fill="none" stroke={INK} strokeWidth="2" />
      <g transform="rotate(-18 86 99)">
        <path d="M76 92 L84 88 H100 V110 H84 L76 106 Z" fill={INK} />
        <circle cx="81.5" cy="99" r="2.4" fill={CLAY} />
      </g>
      <Grain id={`${id}n`} />
    </Svg>
  );
}

/** E · Ink Studio: a riso-printed "Ni" monogram, clay over sage, slightly out of register. */
function StudioIcon({ size }: { size: number }) {
  const id = useId().replace(/:/g, "");
  const text = { fontFamily: "Caprasimo, serif", fontSize: 76, textAnchor: "middle" } as const;
  return (
    <Svg size={size} title="Ink Studio icon">
      <rect width="120" height="120" fill={PAPER} />
      <text x="64" y="90" {...text} fill={SAGE} style={{ mixBlendMode: "multiply" }}>
        Ni
      </text>
      <text x="59" y="85" {...text} fill={CLAY} style={{ mixBlendMode: "multiply" }}>
        Ni
      </text>
      {/* a registration mark, the printer's crosshair */}
      <g stroke={INK} strokeWidth="1.6" fill="none" opacity="0.8">
        <circle cx="96" cy="22" r="5" />
        <line x1="96" y1="13" x2="96" y2="31" />
        <line x1="87" y1="22" x2="105" y2="22" />
      </g>
      <Grain id={`${id}n`} strength={0.22} />
    </Svg>
  );
}

function png(src: string, alt: string) {
  return function PngIcon({ size }: { size: number }) {
    return <img src={src} width={size} height={size} alt={alt} style={{ display: "block" }} />;
  };
}

export type Direction = {
  key: string;
  /** What the Home Screen shows under the icon (about 11 characters fit). */
  name: string;
  /** Where the artwork came from. */
  source: "Kittl" | "Drawn";
  idea: string;
  why: string;
  Icon: (props: { size: number }) => ReactNode;
};

/** The Kittl icons, each paired with a name. Names and icons mix freely. */
export const GENERATED: Direction[] = [
  {
    key: "a",
    name: "Print Run",
    source: "Kittl",
    idea: "A squeegee pulling clay ink across the screen, a shirt showing through the print.",
    why: "The strongest at 29px: the diagonal and the shirt read before anything else. A print run is a batch of shirts, which is what the app makes.",
    Icon: png(squeegeePng, "Squeegee icon"),
  },
  {
    key: "b",
    name: "Inkwell",
    source: "Kittl",
    idea: "A squat inkwell of clay ink, a shirt on its label, a sprig of sage leaves.",
    why: "Dark ground, so it stands out on a light Home Screen. The leaves carry the shop's 'naturally' without spelling it out.",
    Icon: png(inkwellPng, "Inkwell icon"),
  },
  {
    key: "c",
    name: "NI Studio",
    source: "Kittl",
    idea: "A chunky letterpress “NI” in cream on clay, with a burnt shadow.",
    why: "The shop's initials, as bold as an app icon gets. Says whose app it is rather than what it does.",
    Icon: png(monogramPng, "NI monogram icon"),
  },
  {
    key: "d",
    name: "Listings",
    source: "Kittl",
    idea: "A rubber stamp of the shop's shirt, pressed in clay ink on paper.",
    why: "Keeps today's name and shirt mark; the stamp says approved and sent. The thin ring blurs at 29px.",
    Icon: png(stampPng, "Stamp icon"),
  },
  {
    key: "e",
    name: "Inked",
    source: "Kittl",
    idea: "A carved linocut drop of ink with the shirt left unprinted inside.",
    why: "From the shop's own name, and short. The drop has the most paper around it, so it looks small at Home Screen size.",
    Icon: png(dropPng, "Ink drop icon"),
  },
  {
    key: "f",
    name: "Naturally",
    source: "Kittl",
    idea: "A leaf dipped in ink, one drop falling from its tip.",
    why: "Naturally Inked in one picture. The most beautiful big, the weakest small: thin, and no shirt.",
    Icon: png(leafPng, "Leaf icon"),
  },
];

/** The vector icons drawn by hand, for comparison. */
export const DRAWN: Direction[] = [
  { key: "v1", name: "Inked", source: "Drawn", idea: "A heavy “i” whose dot is a drop of ink.", why: "", Icon: InkedIcon },
  { key: "v2", name: "Inkwell", source: "Drawn", idea: "A clay drop with the shirt left unprinted.", why: "", Icon: InkwellIcon },
  { key: "v3", name: "Backroom", source: "Drawn", idea: "A door ajar, clay light spilling out, a shirt on the rail.", why: "", Icon: BackroomIcon },
  { key: "v4", name: "Listings", source: "Drawn", idea: "Today's shirt, bolder, with a swing tag.", why: "", Icon: ListingsIcon },
  { key: "v5", name: "Ink Studio", source: "Drawn", idea: "A riso “Ni”, clay over sage, out of register.", why: "", Icon: StudioIcon },
];

export function direction(key: string): Direction {
  const found = [...GENERATED, ...DRAWN].find((d) => d.key === key);
  if (!found) throw new Error(`no direction ${key}`);
  return found;
}
