import { useState } from "react";

/** Whether the listing's prints are shown close up. Each listing starts with whole shirts: up
 * close a print that sits too low looks fine. */
export function useZoom(row: string): { zoomed: boolean; toggle: () => void } {
  const [zoom, setZoom] = useState({ row, on: false });
  if (zoom.row !== row) setZoom({ row, on: false });
  return {
    zoomed: zoom.row === row && zoom.on,
    toggle: () => setZoom(({ on }) => ({ row, on: !on })),
  };
}
