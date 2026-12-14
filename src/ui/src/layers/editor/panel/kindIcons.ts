import type { Kind } from "../../core/types";

export const KIND_ICONS: Record<Kind, string> = {
  text: "M5 7V5h14v2M12 5v14m-3 0h6",
  number: "M9.5 4l-2 16m9-16l-2 16M5 9h15M4 15h15",
  colour: "M12 4a8 8 0 1 0 0 16 3 3 0 0 0 0-6h-1a2 2 0 0 1 0-4h4a3 3 0 0 0-3-6Z",
  image: "M4 5h16v14H4ZM4 17l6-6 4 4 3-3 3 3M9 8h.01",
  font: "M5 20 12 4l7 16M8 14h8",
  visible:
    "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
};
