import { useId } from "react";

/**
 * The multi-artwork scene's plain garment drawing (design/screens/multiArtwork/ShirtPreview),
 * standing in for the profile's colour-matrix preview template, with two additions the
 * custom listing needs: a dashed print area with a line of text when there is nothing to
 * print yet, and a faded print for a picture that is not a real design.
 */
export function Shirt({
  colour,
  artwork,
  label,
  faded = false,
  placeholder,
}: {
  colour: string;
  artwork: string | null;
  label: string;
  faded?: boolean;
  placeholder?: string;
}) {
  const shade = useId();
  const dark = isDark(colour);
  const ink = dark ? "#f5ead8" : "#201e1d";
  return (
    <svg className="ma-shirt" viewBox="0 0 400 420" role="img" aria-label={label}>
      <defs>
        <linearGradient id={shade} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.14" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.18" />
        </linearGradient>
      </defs>
      <path
        d="M140 34 C160 56 240 56 260 34 L344 70 L384 158 L322 184 L312 156 L314 402 L86 402 L88 156 L78 184 L16 158 L56 70 Z"
        fill={colour}
      />
      <path
        d="M140 34 C160 56 240 56 260 34 L344 70 L384 158 L322 184 L312 156 L314 402 L86 402 L88 156 L78 184 L16 158 L56 70 Z"
        fill={`url(#${shade})`}
      />
      <path d="M140 34 C156 70 244 70 260 34" fill="none" stroke="#000" strokeOpacity="0.18" strokeWidth="5" />
      {artwork !== null && (
        <image href={artwork} x="124" y="96" width="152" height="152" opacity={faded ? 0.5 : 1} />
      )}
      {placeholder !== undefined && (
        <>
          <rect
            x="124"
            y="96"
            width="152"
            height="152"
            rx="10"
            fill="none"
            stroke={ink}
            strokeOpacity="0.45"
            strokeWidth="2.5"
            strokeDasharray="8 7"
          />
          <foreignObject x="132" y="140" width="136" height="70">
            <div className="cdt-shirt__placeholder" style={{ color: ink }}>
              {placeholder}
            </div>
          </foreignObject>
        </>
      )}
    </svg>
  );
}

function isDark(hex: string): boolean {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}
