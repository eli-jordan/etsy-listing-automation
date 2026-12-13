// SPIKE, throwaway. Small stroke icons (24px grid).
const P = {
  shape: (
    <>
      <rect x="3.5" y="10.5" width="10" height="10" rx="2" />
      <circle cx="15.5" cy="8.5" r="5" />
    </>
  ),
  rect: <rect x="4" y="6" width="16" height="12" rx="2.5" />,
  ellipse: <ellipse cx="12" cy="12" rx="8.5" ry="7" />,
  line: <path d="M5 19L19 5" />,
  triangle: <path d="M12 4.5l8.5 15h-17z" />,
  star: <path d="M12 3.8l2.5 5.3 5.7.7-4.2 3.9 1.1 5.7L12 16.6l-5.1 2.8 1.1-5.7-4.2-3.9 5.7-.7z" />,
  warning: (
    <>
      <path d="M12 4l9 15.5H3z" />
      <path d="M12 10v4m0 2.8v.2" />
    </>
  ),
  hash: <path d="M9.5 4l-2 16m9-16l-2 16M5 9h15M4 15h15" />,
  tag: (
    <>
      <path d="M3.5 12.2V4.5a1 1 0 011-1h7.7l8.3 8.3a1.4 1.4 0 010 2l-6.7 6.7a1.4 1.4 0 01-2 0z" />
      <circle cx="8" cy="8" r="1.4" />
    </>
  ),
  font: <path d="M3.5 19L8.5 5l5 14M5.3 14.5h6.4M15.5 11.2a3 3 0 015.5 1.6V19m0-3.2c0 1.8-1.3 3.4-3.1 3.4-1.4 0-2.4-.9-2.4-2.1 0-1.5 1.4-2.3 3.2-2.3H21" />,
  type: <path d="M5 7V5h14v2M12 5v14m-3 0h6" />,
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 100 17c1.2 0 1.8-.8 1.8-1.7 0-1.1-.9-1.4-.9-2.4 0-.9.7-1.6 1.7-1.6h2a3.9 3.9 0 003.9-3.9C20.5 6.9 16.7 3.5 12 3.5z" />
      <circle cx="7.8" cy="11" r=".9" fill="currentColor" />
      <circle cx="10.5" cy="7.3" r=".9" fill="currentColor" />
      <circle cx="15" cy="7.6" r=".9" fill="currentColor" />
    </>
  ),
  error: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.8v4.6m0 3v.2" />
    </>
  ),
  up: <path d="M7 14l5-5 5 5" />,
  down: <path d="M7 10l5 5 5-5" />,
  select: <path d="M5 3.5l13 6.2-5.6 1.7-2 5.6L5 3.5z" />,
  hand: (
    <path d="M8 11V5.5a1.5 1.5 0 013 0V10m0-.5V4a1.5 1.5 0 013 0v6m0-4.5a1.5 1.5 0 013 0V13c0 4-2.6 7-6.5 7-2.6 0-4.3-1.2-5.6-3.3L4.3 13.6a1.4 1.4 0 012.2-1.7L8 13.5" />
  ),
  text: <path d="M5 6.5V5h14v1.5M12 5v14m-3 0h6" />,
  image: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="M20.5 16l-5-5-9 8.5" />
    </>
  ),
  sticker: (
    <>
      <path d="M20.5 12.5A8.5 8.5 0 1111.5 3.5c0 4.5 4.5 9 9 9z" />
      <path d="M11.5 3.5c0 5 4 9 9 9" />
      <path d="M8.5 14.5c.8 1 2 1.5 3.3 1.5" />
      <circle cx="8.5" cy="10" r=".6" fill="currentColor" />
    </>
  ),
  polaroid: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="1.8" transform="rotate(-6 12 12)" />
      <rect x="6.6" y="5.6" width="10.8" height="9.6" rx=".6" transform="rotate(-6 12 12)" />
    </>
  ),
  preset: (
    <>
      <path d="M12 3.5l8.5 4.5-8.5 4.5L3.5 8 12 3.5z" />
      <path d="M3.5 12l8.5 4.5 8.5-4.5" />
      <path d="M3.5 16l8.5 4.5 8.5-4.5" />
    </>
  ),
  undo: <path d="M9 7L4.5 11.5 9 16M5 11.5h9.5a5 5 0 010 10H12" />,
  redo: <path d="M15 7l4.5 4.5L15 16m4-4.5H9.5a5 5 0 000 10H12" />,
  duplicate: (
    <>
      <rect x="8.5" y="8.5" width="12" height="12" rx="2.5" />
      <path d="M15.5 8.5v-3a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2h3" />
    </>
  ),
  trash: <path d="M4.5 6.5h15M9.5 6.5V4.5h5v2m3 0l-.8 12.2a2 2 0 01-2 1.8H9.3a2 2 0 01-2-1.8L6.5 6.5m3.5 4v6m4-6v6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  chevronDown: <path d="M6 9.5l6 6 6-6" />,
  chevronLeft: <path d="M14.5 6l-6 6 6 6" />,
  chevronRight: <path d="M9.5 6l6 6-6 6" />,
  link: <path d="M10 14a4.5 4.5 0 006.4.1l3-3a4.5 4.5 0 00-6.4-6.4l-1.2 1.2M14 10a4.5 4.5 0 00-6.4-.1l-3 3a4.5 4.5 0 006.4 6.4l1.2-1.2" />,
  unlink: <path d="M14.5 9.5l5-5m-15 15l5-5M9 4.5v2m-4.5 2.5h2M15 19.5v-2m4.5-2.5h-2M8 12.5l-3 3a3.2 3.2 0 004.5 4.5l3-3m4-4l3-3a3.2 3.2 0 00-4.5-4.5l-3 3" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  front: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="2" fill="currentColor" fillOpacity=".18" />
      <path d="M5 15V7a2 2 0 012-2h8" />
    </>
  ),
  back: (
    <>
      <rect x="5" y="5" width="11" height="11" rx="2" />
      <path d="M19 9v8a2 2 0 01-2 2H9" />
    </>
  ),
  upload: <path d="M12 15.5V4.5m-4.5 4.5L12 4.5 16.5 9M4.5 15v2.5a2 2 0 002 2h11a2 2 0 002-2V15" />,
  download: <path d="M12 4.5v11m-4.5-4.5l4.5 4.5 4.5-4.5M4.5 15v2.5a2 2 0 002 2h11a2 2 0 002-2V15" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6" />
      <path d="M20 20l-4.5-4.5" />
    </>
  ),
  edit: <path d="M14.5 5.5l4 4L8 20H4v-4L14.5 5.5zM12.5 7.5l4 4" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  eyeOff: <path d="M4 4l16 16M10 6c.6-.1 1.3-.2 2-.2 6 0 9.5 6.5 9.5 6.5a15 15 0 01-2.6 3.4M6.3 7.6C3.9 9.3 2.5 12 2.5 12S6 18.5 12 18.5c1.4 0 2.6-.3 3.7-.8M10 10a2.8 2.8 0 004 4" />,
  variable: <path d="M8 4.5c-2 0-2.5 1-2.5 3s.2 3-2 4.5c2.2 1.5 2 2.5 2 4.5s.5 3 2.5 3m8-15c2 0 2.5 1 2.5 3s-.2 3 2 4.5c-2.2 1.5-2 2.5-2 4.5s-.5 3-2.5 3" />,
  sparkle: <path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6-5.6-1.9 5.6-1.9L12 3.5z" />,
  more: (
    <>
      <circle cx="6" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="18" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  layers: <path d="M12 4l8 4-8 4-8-4 8-4zm-8 8l8 4 8-4" />,
  lock: <path d="M7 11V8a5 5 0 0110 0v3M5.5 11h13v9h-13z" />,
  alignLeft: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  alignCenter: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  alignRight: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  bold: <path d="M7 5h6a3.5 3.5 0 010 7H7zm0 7h7a3.5 3.5 0 010 7H7z" />,
  arc: <path d="M4 16c3-6 13-6 16 0" />,
  reset: <path d="M4.5 12a7.5 7.5 0 102.2-5.3M4.5 4.5v4h4" />,
  group: (
    <>
      <path d="M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2" />
      <rect x="7.5" y="7.5" width="5.5" height="5.5" rx="1" />
      <rect x="11" y="11" width="5.5" height="5.5" rx="1" />
    </>
  ),
  ungroup: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1.2" />
      <rect x="13" y="13" width="7" height="7" rx="1.2" />
      <path d="M15 5h3a1 1 0 011 1v3M9 19H6a1 1 0 01-1-1v-3" strokeDasharray="2 2" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </>
  ),
};

export function Icon({ name, size = 18, stroke = 1.7, className }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {P[name]}
    </svg>
  );
}
