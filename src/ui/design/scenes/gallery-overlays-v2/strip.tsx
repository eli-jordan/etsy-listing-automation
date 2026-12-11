import { useState } from "react";
import { GALLERY, NEWEST, sample, type Entry } from "./_data";
import { EditorScreen } from "./_page";

export const meta = {
  title: "Add with a chip, edit from the tile · v2",
  viewport: "monitor",
  description: "B chosen: a colour chip adds a mockup as today, with the newest proof and no overlays; every mockup tile has one Edit button.",
};

const FOLDED = "cc1717-folded-with-hat-and-leaf";
const added = (colour: string): Entry => ({ kind: "mockup", template: FOLDED, colour, sample: NEWEST, overlays: [] });

export default function Frame() {
  const [media, setMedia] = useState<Entry[]>([...GALLERY, added("butter")]);
  const [last, setLast] = useState<string | null>("butter");
  const on = [...new Set(media.flatMap((e) => (e.kind === "mockup" && e.template === FOLDED ? [e.colour] : [])))];
  const toggle = (colour: string) => {
    if (on.includes(colour)) {
      // Like today: the chip takes its plain entry away. An image with overlays stays.
      setMedia((m) => m.filter((e) => !(e.kind === "mockup" && e.template === FOLDED && e.colour === colour && e.overlays.length === 0)));
      setLast(null);
    } else {
      setMedia((m) => [...m, added(colour)]);
      setLast(colour);
    }
  };
  const newest = sample(NEWEST.id);
  const index = last === null ? null : media.findIndex((e) => e.kind === "mockup" && e.template === FOLDED && e.colour === last && e.overlays.length === 0);
  return (
    <EditorScreen
      media={media}
      preview={media[index ?? 0]}
      selected={index}
      locatorOn={on}
      onToggleColour={toggle}
      reelNote={
        last !== null && (
          <p className="text-xs text-ink-soft m-0 mb-2" role="status">
            {`Added ${FOLDED} · ${last} as image ${(index ?? 0) + 1}: it prints the newest proof, ${newest?.label} · proof ${NEWEST.proof}, with no overlays. Edit to change either.`}
          </p>
        )
      }
    />
  );
}
