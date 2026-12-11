// v1 tracks the live app components; exact state: git
import { TODAY } from "./_data";
import { EditorScreen } from "./_page";

export const meta = {
  title: "Today · hand-made polaroid images · v1",
  viewport: "monitor",
  description: "Reference: today the three polaroid images are hand-made ./gallery/*-with-photo.png files that go stale when a sample changes.",
};

export default function Frame() {
  return (
    <EditorScreen
      media={TODAY}
      preview={TODAY[0]}
      selected={0}
      tileFoot={(e) =>
        e.kind === "file" && e.ref.startsWith("./gallery/") ? (
          <span className="block mt-[3px] text-2xs text-center text-danger">Hand-made, goes stale</span>
        ) : null
      }
    />
  );
}
