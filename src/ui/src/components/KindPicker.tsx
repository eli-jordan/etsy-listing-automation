import { useState } from "react";
import { assignKind, templatePath } from "../api/calibrator";
import { client, dataOf } from "../api/client";
import { useData } from "../shell/query";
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
  const report =
    useData({
      queryKey: ["colour-report", templateName],
      queryFn: () =>
        dataOf(client.GET("/api/templates/{name}/colour-report", templatePath(templateName))).catch(
          () => [],
        ),
    }).data ?? [];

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
    <section className="kind-picker flex max-w-[640px] flex-col gap-3 rounded-lg border border-divider bg-surface p-6 [box-shadow:var(--shadow-sm)] phone:p-3">
      <h2 className="m-0 text-xl">What kind of template is this?</h2>
      <p className="m-0 text-sm text-ink-soft">
        {templateName} · {report.length || "no"} photo{report.length === 1 ? "" : "s"} · not
        calibrated
      </p>

      <div className="grid grid-cols-[repeat(3,_1fr)] gap-2">
        {KINDS.map((option) => {
          const disabled = option.kind === "colour-matrix" && colourMatrixDisabled;
          return (
            <label
              key={option.kind}
              className={`flex cursor-pointer flex-col items-center gap-1 rounded-md border-[1.5px] p-3 text-center phone:min-h-[56px] [&_input]:accent-accent phone:[&_input]:size-[22px] ${
                kind === option.kind
                  ? "border-accent bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--color-neutral-100))]"
                  : "border-divider bg-neutral-100"
              }${disabled ? " cursor-not-allowed opacity-45" : ""}`}
            >
              <input
                type="radio"
                name="template-kind"
                value={option.kind}
                checked={kind === option.kind}
                disabled={disabled}
                onChange={() => setChosen(option.kind)}
              />
              <span className="font-semibold text-md">{option.label}</span>
              <span className="text-xs text-ink-soft">
                {disabled ? "needs more than one photo" : option.blurb}
              </span>
            </label>
          );
        })}
      </div>

      {kind === "colour-matrix" && report.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border border-dashed border-divider p-3">
          <h3 className="eyebrow m-0 mb-1">Colours read from filenames</h3>
          <ul className="list-none m-0 p-0 flex flex-col gap-[2px]">
            {report.map((row) => (
              <li
                key={row.filename}
                className="kind-picker__file flex justify-between gap-2 text-sm phone:wrap-anywhere"
              >
                <span className="kind-picker__filename [font-family:ui-monospace,_'Cascadia_Mono',_Menlo,_monospace] phone:wrap-anywhere">
                  {row.filename}
                </span>
                <span className={row.clean ? "text-accent-2-700" : "text-accent-700"}>
                  {row.colour} {row.clean ? "✓" : "(will rename)"}
                </span>
              </li>
            ))}
          </ul>
          {messy.length > 0 && (
            <p className="kind-picker__warn mx-0 mt-1 mb-0 text-xs text-accent-700">
              {`${messy.length} filename${messy.length === 1 ? " is" : "s are"} not a colour slug`}
              {" — rename to <colour>.png so the file on disk matches the colour it means."}
            </p>
          )}
          <p className="m-0 text-xs text-ink-faint">
            The filename is the colour; there is no mapping to set.
          </p>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <span className="text-sm text-ink-soft" role="status">
          {status}
        </span>
        <button
          type="button"
          className="btn btn-primary phone:min-h-[46px] phone:flex-1"
          onClick={handleAssign}
        >
          Start calibrating →
        </button>
      </div>
    </section>
  );
}
