// One pin's details (interactions, *Pin details*), lifted from the prototype's PinDetails.tsx:
// why, Change image and Edit text, the title and description versions, the facts, and Move to
// another day. A pin gone to Pinterest shows its words and facts only.
import { useState } from "react";
import { useData } from "../../shell/query";
import { DayChips, EditText, PinFacts, PinTools, PromptUsed, Variants } from "./pieces";
import type { Pin } from "./week";
import { optionsQuery, whyLine } from "./weekPage";

const NONE: readonly string[] = [];

/** On a phone the pin's page passes its sheets: Change image and Edit text open them rather
 * than a popover and an inline form (interactions, *Pin details*). */
type Sheets = { changeImage: () => void; editText: () => void };

export function PinDetails({ pin, sheets }: { pin: Pin; sheets?: Sheets }) {
  const [inline, setEditing] = useState(false);
  const editing = inline && !sheets;
  const options = useData(optionsQuery(pin.id)).data;
  return (
    <div className="pp-details">
      <p className="pp-why">
        <b>Why this pin</b> {whyLine(pin)}
      </p>
      {!pin.locked && (
        <PinTools
          pin={pin}
          onEdit={sheets ? sheets.editText : () => setEditing(true)}
          {...(sheets ? { onChangeImage: sheets.changeImage } : {})}
        />
      )}
      {!pin.locked && editing && (
        <EditText key={`${pin.id}-${pin.title}`} pin={pin} onDone={() => setEditing(false)} />
      )}
      {!pin.locked && !editing && <Variants pin={pin} variants={options?.variants ?? []} />}
      {pin.locked && (
        <div>
          <p className="pp-label">Title and description</p>
          <p className="font-semibold">{pin.title}</p>
          <p className="pp-note">{pin.description}</p>
        </div>
      )}
      <PromptUsed pin={pin} />
      <PinFacts pin={pin} boards={options?.boards ?? NONE} />
      {!pin.locked && <DayChips pin={pin} />}
    </div>
  );
}
