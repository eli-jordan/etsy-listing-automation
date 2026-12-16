import { useState } from "react";
import { store, stored } from "../../stored";

const FULL_SCREEN = "image-editor-full-screen";

export function useFullScreen(): [boolean, () => void] {
  const [full, setFull] = useState(() => stored(FULL_SCREEN) === "1");
  return [
    full,
    () => {
      setFull(!full);
      store(FULL_SCREEN, full ? "0" : "1");
    },
  ];
}
