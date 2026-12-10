import { useState } from "react";
import { uploadDesign } from "../api/calibrator";
import { testDesignsQuery } from "../api/queries";
import { queryClient, useData } from "../shell/query";
import type { DesignSummary } from "../types";

interface Props {
  value: string;
  onChange: (id: string) => void;
}

const NO_DESIGNS: DesignSummary[] = [];

/** The view bar's design select and upload: what the preview prints. */
export function TestDesignPicker({ value, onChange }: Props) {
  const read = useData(testDesignsQuery);
  const designs = read.data ?? NO_DESIGNS;
  // An upload's own note replaces a failed load's.
  const [uploadStatus, setStatus] = useState<string | null>(null);
  const status = uploadStatus ?? (read.error ? "could not load test designs" : "");

  const bundled = designs.filter((d) => d.source === "bundled");
  const uploads = designs.filter((d) => d.source === "upload");

  function handleUpload(file: File | undefined): void {
    if (!file) return;
    setStatus("uploading…");
    uploadDesign(file)
      .then((added) => {
        // Spliced in, not re-fetched: a round trip would leave the new design briefly
        // unselectable in the list that just gained it.
        queryClient.setQueryData(testDesignsQuery.queryKey, (current = NO_DESIGNS) =>
          current.some((d) => d.id === added.id) ? current : [...current, added],
        );
        setStatus("");
        onChange(added.id);
      })
      .catch(() => setStatus("upload failed"));
  }

  return (
    <section className="test-design m-0 inline-flex min-w-0 flex-row items-center gap-2 rounded-lg [border:0] [background:transparent] p-0 [@media(max-width:900px)]:flex-wrap phone:flex-[1_1_100%]">
      <h3 className="eyebrow m-0 whitespace-nowrap phone:w-[56px] phone:flex-none">Design</h3>

      <select
        className="input min-w-0 p-[4px] font-body text-sm [.mg-frame_&]:w-[132px] phone:min-h-[44px] phone:flex-1 phone:px-[8px] phone:py-[4px] phone:text-ellipsis phone:[.mg-frame_&]:w-auto"
        aria-label="Test design"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <optgroup label="Bundled">
          {bundled.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </optgroup>
        {uploads.length > 0 && (
          <optgroup label="My uploads">
            {uploads.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </optgroup>
        )}
      </select>

      <label
        className="m-0 cursor-pointer text-2xs whitespace-nowrap text-accent-700 phone:grid phone:min-h-[44px] phone:flex-none phone:place-items-center phone:px-2 phone:py-0 phone:text-md [&_input[type=file]]:hidden"
        title="Upload a PNG design"
      >
        <span>+ Upload</span>
        <input type="file" accept="image/png" onChange={(e) => handleUpload(e.target.files?.[0])} />
      </label>

      <p className="m-0 min-h-[1em] text-xs text-ink-soft empty:hidden" role="status">
        {status}
      </p>
    </section>
  );
}
