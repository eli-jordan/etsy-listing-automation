import { describeRef, evaluate, refOf } from "../../core/refs";
import type { Env, Kind } from "../../core/types";

export const KIND_ICONS: Record<Kind, string> = {
  text: "M5 7V5h14v2M12 5v14m-3 0h6",
  number: "M9.5 4l-2 16m9-16l-2 16M5 9h15M4 15h15",
  colour:
    "M12 3a9 9 0 1 0 0 18c1.2 0 1.8-.9 1.8-1.8 0-1-.9-1.4-.9-2.4 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8ZM7.5 12h.01M10 7.8h.01M15 7.8h.01",
  image: "M4 5h16v14H4ZM4 17l6-6 4 4 3-3 3 3M9 8h.01",
  font: "M2 18 7 6l5 12M3.6 14.5h6.8M21 11v7M21 14.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  visible:
    "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
};

/** A reference's kind, and the colour it gives on this image when it is one. */
export function refLook(path: string, env: Env, slot: Kind): { kind: Kind; colour?: string } {
  const kind = describeRef(path, env.ctx, env.vars)?.type ?? slot;
  const { value } = evaluate(refOf(path), "colour", env);
  const shown = kind === "colour" || slot === "colour";
  return shown && typeof value === "string" ? { kind, colour: value } : { kind };
}
