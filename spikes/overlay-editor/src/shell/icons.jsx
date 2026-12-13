// SPIKE, throwaway. The real app's sidebar icons (its own SVGs, and Phosphor look-alikes drawn
// inline so the spike needs no icon package).
const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round", strokeLinejoin: "round" };

const PATHS = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
    </>
  ),
  listings: (
    <>
      <circle cx="4.5" cy="6" r="1.1" fill="currentColor" stroke="none" />
      <line x1="8.5" y1="6" x2="20" y2="6" />
      <circle cx="4.5" cy="12" r="1.1" fill="currentColor" stroke="none" />
      <line x1="8.5" y1="12" x2="20" y2="12" />
      <circle cx="4.5" cy="18" r="1.1" fill="currentColor" stroke="none" />
      <line x1="8.5" y1="18" x2="20" y2="18" />
    </>
  ),
  orders: <path d="M4 3.5h16v17l-2.7-1.6-2.6 1.6-2.7-1.6-2.7 1.6-2.6-1.6L4 20.5zM8 9h8M8 13h8" />,
  batches: <path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5L12 12l8.5-4.5M12 12v9M7.8 5.3l8.5 4.5" />,
  stack: <path d="M12 3.5l8.5 4.5L12 12.5 3.5 8zM3.5 12L12 16.5 20.5 12M3.5 16L12 20.5 20.5 16" />,
  mockups: (
    <>
      <rect x="7.5" y="7.5" width="13.5" height="13.5" rx="2" />
      <path d="M3.5 15.5v-10a2 2 0 0 1 2-2h10" />
    </>
  ),
  components: (
    <>
      <circle cx="7.5" cy="7.5" r="4" />
      <rect x="13" y="13" width="8" height="8" rx="1.5" />
      <path d="M17 3.5l4 6.5h-8z" />
      <path d="M3.5 13.5h8v7.5h-8z" strokeDasharray="2 2.2" />
    </>
  ),
  gear: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8l1.7 2.4 2.9-.6.6 2.9 2.4 1.7-1.3 2.8 1.3 2.8-2.4 1.7-.6 2.9-2.9-.6L12 21.2l-1.7-2.4-2.9.6-.6-2.9L4.4 14.8 5.7 12 4.4 9.2l2.4-1.7.6-2.9 2.9.6z" />
    </>
  ),
  back: <path d="M19.5 12h-15m6-6l-6 6 6 6" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  expand: <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />,
  shrink: <path d="M20 4l-6 6m0-5v5h5M4 20l6-6m0 5v-5H5" />,
  pencil: <path d="M14.5 5.5l4 4L8 20H4v-4L14.5 5.5zM12.5 7.5l4 4" />,
  layers: <path d="M12 4l8 4-8 4-8-4 8-4zm-8 8l8 4 8-4" />,
  trash: <path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  caret: <path d="M6 9.5l6 6 6-6" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.6v.01" />
    </>
  ),
  shirt: <path d="M8 3 L6 6 L4 8 L5 11 L8 10 L8 20 L16 20 L16 10 L19 11 L20 8 L18 6 L16 3 Q14 5 12 5 Q10 5 8 3 Z" />,
};

export function Ico({ name, size = 18, ...rest }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} {...S} aria-hidden="true" {...rest}>
      {PATHS[name]}
    </svg>
  );
}

/** The real IssuesBanner's warning triangle: colours on the shapes, never the text colour. */
export function WarnIcon({ size = 15 }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d="M10.3 3.9a2 2 0 0 1 3.4 0l8.1 14.1A2 2 0 0 1 20.1 21H3.9a2 2 0 0 1-1.7-3z" fill="var(--color-warning)" />
      <path d="M12 9v4.6M12 17.2v.01" fill="none" stroke="var(--color-warning-ink)" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
