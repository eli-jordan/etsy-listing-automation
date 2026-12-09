import { useCallback, useState } from "react";
import { assignKind, getColourReport } from "../api/calibrator";
import { useResource } from "../hooks/useResource";
import type { TemplateKind } from "../types";

function effectiveKind(chosen: TemplateKind | null, colourMatrixDisabled: boolean): TemplateKind {
  if (colourMatrixDisabled) return chosen && chosen !== "colour-matrix" ? chosen : "single";
  return chosen ?? "colour-matrix";
}

const KINDS: { kind: TemplateKind; label: string; blurb: string }[] = [
  { kind: "colour-matrix", label: "Colour Matrix", blurb: "one photo per colour" },
  { kind: "multiple", label: "Multiple", blurb: "many garments, one photo" },
  { kind: "single", label: "Single", blurb: "one photo, one garment" },
];

interface Props {
  templateName: string;
  onAssigned: () => void;
}

export function KindPicker({ templateName, onAssigned }: Props) {
  const [chosen, setChosen] = useState<TemplateKind | null>(null);
  const [status, setStatus] = useState("");
  const loadReport = useCallback(
    () => getColourReport(templateName).catch(() => []),
    [templateName],
  );
  const report = useResource(loadReport).data ?? [];

  const photos = report.length;
  const colourMatrixDisabled = photos === 1;
  const kind = effectiveKind(chosen, colourMatrixDisabled);

  const messy = report.filter((row) => !row.clean);

  function handleAssign(): void {
    setStatus("saving…");
    assignKind(templateName, kind)
      .then(() => {
        setStatus("");
        onAssigned();
      })
      .catch(() => setStatus("could not set the kind"));
  }

  return (
    <section className="kind-picker">
      <h2 className="m-0 text-[25px]">What kind of template is this?</h2>
      <p className="m-0 text-[12px] text-ink-55">
        {templateName} · {report.length || "no"} photo{report.length === 1 ? "" : "s"} · not
        calibrated
      </p>

      <div className="grid grid-cols-[repeat(3,_1fr)] gap-2">
        {KINDS.map((option) => {
          const disabled = option.kind === "colour-matrix" && colourMatrixDisabled;
          return (
            <label
              key={option.kind}
              className={`kind-picker__option${
                kind === option.kind ? " kind-picker__option--active" : ""
              }${disabled ? " kind-picker__option--disabled" : ""}`}
            >
              <input
                type="radio"
                name="template-kind"
                value={option.kind}
                checked={kind === option.kind}
                disabled={disabled}
                onChange={() => setChosen(option.kind)}
              />
              <span className="font-semibold text-[13px]">{option.label}</span>
              <span className="text-[11px] text-ink-60">
                {disabled ? "needs more than one photo" : option.blurb}
              </span>
            </label>
          );
        })}
      </div>

      {kind === "colour-matrix" && report.length > 0 && (
        <div className="kind-picker__report">
          <h3 className="m-0 mb-1 font-body text-[10px] font-semibold tracking-[0.1em] uppercase text-ink-55">
            Colours read from filenames
          </h3>
          <ul className="list-none m-0 p-0 flex flex-col gap-[2px]">
            {report.map((row) => (
              <li key={row.filename} className="kind-picker__file">
                <span className="kind-picker__filename">{row.filename}</span>
                <span
                  className={
                    row.clean
                      ? "kind-picker__colour"
                      : "kind-picker__colour kind-picker__colour--warn"
                  }
                >
                  {row.colour} {row.clean ? "✓" : "(will rename)"}
                </span>
              </li>
            ))}
          </ul>
          {messy.length > 0 && (
            <p className="kind-picker__warn">
              {`${messy.length} filename${messy.length === 1 ? " is" : "s are"} not a colour slug`}
              {" — rename to <colour>.png so the file on disk matches the colour it means."}
            </p>
          )}
          <p className="m-0 text-[11px] text-ink-50">
            The filename is the colour; there is no mapping to set.
          </p>
        </div>
      )}

      <div className="kind-picker__actions">
        <span className="text-[12px] text-ink-55" role="status">
          {status}
        </span>
        <button type="button" className="btn btn-primary" onClick={handleAssign}>
          Start calibrating →
        </button>
      </div>
    </section>
  );
}
