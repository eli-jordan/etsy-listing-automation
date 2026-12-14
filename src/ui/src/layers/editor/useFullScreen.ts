import { useState } from "react";

const FULL_SCREEN = "image-editor-full-screen";

export function useFullScreen(): [boolean, () => void] {
  const [full, setFull] = useState(() => {
    try {
      return localStorage.getItem(FULL_SCREEN) === "1";
    } catch {
      return false;
    }
  });
  return [
    full,
    () => {
      setFull(!full);
      try {
        localStorage.setItem(FULL_SCREEN, full ? "0" : "1");
      } catch {
        // A browser without storage forgets it.
      }
    },
  ];
}
