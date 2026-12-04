// The page asks the extension's content script to run the hourly check against this
// simulator, and hears back how it went (src/browser-extension/chrome/src/content).
export const CHECK_NOW_EVENT = "studio-assist:check-now";
export const CHECKED_EVENT = "studio-assist:checked";

export interface Toast {
  text: string;
  error?: boolean;
}

export type Say = (toast: Toast) => void;
