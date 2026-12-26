import { createContext } from "react";
import type { BlockerFunction } from "react-router-dom";

/** A page that saves before it is left. */
export interface LeavingPage {
  /** Whether this way out waits. */
  holds: BlockerFunction;
  /** Saves; whether the page may be left. */
  leave: () => Promise<boolean>;
  /** For an editor on the page that holds its own ways out: a router asks one blocker only, so the
   * editor's asks for the page too. Returns what gives that back. */
  takeOver: () => () => void;
}

export const LeavingPageContext = createContext<LeavingPage | null>(null);
