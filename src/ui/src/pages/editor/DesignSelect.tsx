import { useRef, useState } from "react";
import { designThumbnailUrl, uploadDesign } from "../../api/calibrator";
import { listingDesignThumbnailUrl } from "../../api/listings";
import { designLibraryQuery, NO_DESIGNS, testDesignsQuery } from "../../api/queries";
import { queryClient, useData } from "../../shell/query";
import type { DesignSummary } from "../../types";
import { type PreviewDesign, samePreview } from "./previewDesign";
import { ROW, ROW_CHANGE, ROW_NAME, ROW_TEXT, SELECT } from "./designRow";

interface Props {
  preview: PreviewDesign;
  onPreview: (preview: PreviewDesign) => void;
}

const RECENT_DESIGNS_OFFERED = 4;
const NO_TESTS: DesignSummary[] = [];

export function DesignSelect({ preview, onPreview }: Props) {
  const tests = useData(testDesignsQuery).data ?? NO_TESTS;
  const input = useRef<HTMLInputElement>(null);
  const designs = useData(designLibraryQuery).data ?? NO_DESIGNS;
  const [picking, setPicking] = useState(false);
  const [status, setStatus] = useState("");

  const label =
    preview.kind === "test"
      ? (tests.find((d) => d.id === preview.id)?.label ?? preview.id)
      : preview.name;

  function pick(next: PreviewDesign) {
    onPreview(next);
    setPicking(false);
  }

  function upload(file: File | undefined) {
    if (!file) return;
    setStatus("uploading…");
    uploadDesign(file)
      .then((added) => {
        queryClient.setQueryData(testDesignsQuery.queryKey, (current = NO_TESTS) =>
          current.some((d) => d.id === added.id) ? current : [...current, added],
        );
        setStatus("");
        pick({ kind: "test", id: added.id });
      })
      .catch(() => setStatus("upload failed"));
  }

  const isOn = (candidate: PreviewDesign) => samePreview(candidate, preview);

  return (
    <div className={SELECT}>
      <div className={ROW}>
        <img
          className="design-thumb"
          src={
            preview.kind === "test"
              ? designThumbnailUrl(preview.id)
              : listingDesignThumbnailUrl(preview.name)
          }
          alt=""
          loading="lazy"
        />
        <div className={ROW_TEXT}>
          <div className={ROW_NAME}>Preview design: {label}</div>
          <div className="text-xs [font-family:ui-monospace,'Cascadia_Mono',Menlo,monospace] text-ink-soft phone:[overflow-wrap:anywhere]">
            Only for previewing this template — each listing in a batch gets its own design
          </div>
        </div>
        <button
          type="button"
          className={`${ROW_CHANGE} ml-auto`}
          aria-label="Change preview design"
          aria-expanded={picking}
          onClick={() => setPicking((open) => !open)}
        >
          Change ▾
        </button>
      </div>

      {picking && (
        <div className="add-panel">
          <span className="section-label">Preview designs</span>
          <div className="template-grid">
            {tests.map((d) => {
              const candidate: PreviewDesign = { kind: "test", id: d.id };
              return (
                <button
                  key={`test-${d.id}`}
                  type="button"
                  className={
                    isOn(candidate) ? "template-card template-card--active" : "template-card"
                  }
                  onClick={() => pick(candidate)}
                >
                  <span className="template-card__name">{d.label}</span>
                  <span className="template-card__kind">
                    {d.source === "bundled" ? "bundled test design" : "uploaded test design"}
                  </span>
                </button>
              );
            })}
            {designs.slice(0, RECENT_DESIGNS_OFFERED).map((d) => {
              const candidate: PreviewDesign = { kind: "design", name: d.name, file: d.file };
              return (
                <button
                  key={`design-${d.name}`}
                  type="button"
                  className={
                    isOn(candidate) ? "template-card template-card--active" : "template-card"
                  }
                  onClick={() => pick(candidate)}
                >
                  <span className="template-card__name">{d.name}</span>
                  <span className="template-card__kind">{d.file}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="btn-like btn-like--ghost btn-sm"
            onClick={() => input.current?.click()}
          >
            Upload a PNG to preview…
          </button>
          <input
            ref={input}
            type="file"
            accept="image/png"
            hidden
            aria-label="Upload a PNG to preview…"
            onChange={(event) => {
              upload(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          {status && (
            <span className="text-sm text-ink-soft" role="status">
              {status}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
