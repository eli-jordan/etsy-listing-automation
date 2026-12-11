// v2 tracks the live app components; exact state: git
import { TODAY } from "./_data";
import { EditorScreen } from "./_page";

export const meta = {
  title: "Today · hand-made polaroid images · v2",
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
        e.kind === "mockup" ? (
          // Today each mockup tile picks its sample here.
          <select className="sample-picker block w-full min-h-[24px] mt-[3px] py-[1px] px-[4px] text-2xs" aria-label="Sample printed" defaultValue={e.sample.id}>
            <option value={e.sample.id}>{`${e.sample.id} · proof ${e.sample.proof}`}</option>
          </select>
        ) : e.ref.startsWith("./gallery/") ? (
          <span className="block mt-[3px] text-2xs text-center text-danger">Hand-made, goes stale</span>
        ) : null
      }
    />
  );
}
