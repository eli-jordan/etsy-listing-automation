import { use } from "react";
import { Chip } from "../../../components/ui/Chip";
import { envFor, evaluate, parse } from "../../core/refs";
import type { Kind, Value } from "../../core/types";
import { refLabel } from "../layerList";
import { RefIcon } from "./KindIcon";
import { markPale } from "./pale";
import { Pictures, useThumbnailUrl } from "./pictures";
import { ReferenceIssues } from "./ReferenceValue";
import type { ReferenceScope } from "./RefInput";

/** A value that reads listing data, where references can't be edited (the phone): its labels
 * and what it shows on this image. */
export function BoundValue({
  label,
  value,
  kind,
  where = "free",
  previewWhere = where,
  vars = [],
}: ReferenceScope & { label: string; value: Value; kind: Kind }) {
  const { context } = use(Pictures);
  const thumbnailUrl = useThumbnailUrl();
  const env = envFor(context, { where: previewWhere, vars });
  const shown = evaluate(value, kind, env);
  return (
    <div role="group" aria-label={label} className="editor-bound">
      <span className="editor-bound-value">
        {parse(value).map((part, index) =>
          part.ref ? (
            <Chip key={index}>
              <RefIcon path={part.ref} env={env} slot={kind} />
              {refLabel(part.ref, context, vars)}
            </Chip>
          ) : (
            <span key={index}>{part.lit}</span>
          ),
        )}
      </span>
      {kind === "image" && shown.value ? (
        <img
          className="editor-image-thumb"
          src={thumbnailUrl(String(shown.value))}
          alt={`${label} on this image`}
          onLoad={markPale}
        />
      ) : (
        <span className="hint">
          Shows <b>{shownText(kind, shown.value)}</b> on this image
        </span>
      )}
      <ReferenceIssues issues={shown.issues} />
      <span className="hint">Change on desktop</span>
    </div>
  );
}

function shownText(kind: Kind, value: Value): string {
  if (kind === "visible") return value === false ? "Hidden" : "Shown";
  return String(value ?? "") || "nothing";
}
