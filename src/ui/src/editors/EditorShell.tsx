import { type ReactNode, useState } from "react";
import { BoxToggle } from "../components/BoxToggle";
import { PreviewPanel, type PreviewJob } from "../components/PreviewPanel";
import { PrintRealismPanel } from "../components/PrintRealismPanel";
import { QuadEditor } from "../components/QuadEditor";
import { TestDesignPicker } from "../components/TestDesignPicker";
import { ViewTabs, type View } from "../components/ViewTabs";
import type { BoundingBox, PhotoSpace, PhotoWarpRenderer } from "../types";
import { LoadingLine } from "../components/ui/EmptyState";

export interface PhotoWarpConfig {
  renderer: PhotoWarpRenderer;
}

export interface CanvasContext {
  imageUrl: string;
  space: PhotoSpace;
  showOutlines: boolean;
}

interface Props<T extends PhotoWarpConfig> {
  rendererControls?: ReactNode;
  templateName: string;
  config: T;
  onChange: (config: T) => void;
  design: string;
  onDesignChange: (design: string) => void;
  space: PhotoSpace | null;
  previewUrl: string | null;
  jobs: PreviewJob[];
  onApprove?: () => void;
  outlineLabel?: string;
  canvas: (ctx: CanvasContext) => ReactNode;
  barExtras?: ReactNode;
  footer?: ReactNode;
}

export function EditorShell<T extends PhotoWarpConfig>({
  rendererControls,
  templateName,
  config,
  onChange,
  design,
  onDesignChange,
  space,
  previewUrl,
  jobs,
  onApprove,
  outlineLabel = "Show design box",
  canvas,
  barExtras,
  footer,
}: Props<T>) {
  const [tab, setTab] = useState<View>("calibrate");
  const [showOutlines, setShowOutlines] = useState(true);
  const calibrating = tab === "calibrate";

  return (
    <main className="app__main">
      <div className="app__preview">
        <div className="app__preview-bar flex flex-wrap items-center gap-2 px-3 py-2 phone:p-2 phone-landscape:m-0 phone-landscape:rounded-lg phone-landscape:bg-surface phone-landscape:[box-shadow:var(--shadow-sm)]">
          <ViewTabs value={tab} onChange={setTab} />
          <TestDesignPicker value={design} onChange={onDesignChange} />
          {calibrating && barExtras}
          {calibrating && (
            <div className="ml-auto phone:ml-0 phone:flex-[1_1_100%]">
              <BoxToggle checked={showOutlines} onChange={setShowOutlines} label={outlineLabel} />
            </div>
          )}
        </div>

        {calibrating &&
          (previewUrl && space ? (
            canvas({ imageUrl: previewUrl, space, showOutlines })
          ) : (
            <LoadingLine className="p-[var(--space-6)_var(--space-3)]">
              Loading preview…
            </LoadingLine>
          ))}

        <PreviewPanel
          templateName={templateName}
          jobs={jobs}
          design={design}
          active={tab === "preview"}
          // Spread rather than passed: under `exactOptionalPropertyTypes` an
          // absent optional prop and one explicitly set to `undefined` are
          // different types, and only `colour-matrix` has an approve action.
          {...(onApprove ? { onApprove } : {})}
        />
        {calibrating && footer}
      </div>

      <aside className="app__controls flex flex-col gap-3">
        {rendererControls}
        <PrintRealismPanel
          displace={config.renderer.config.displace}
          shade={config.renderer.config.shade}
          onDisplaceChange={(displace) =>
            onChange({
              ...config,
              renderer: { ...config.renderer, config: { ...config.renderer.config, displace } },
            })
          }
          onShadeChange={(shade) =>
            onChange({
              ...config,
              renderer: { ...config.renderer, config: { ...config.renderer.config, shade } },
            })
          }
        />
      </aside>
    </main>
  );
}

export function OneBoxCanvas({
  imageUrl,
  space,
  box,
  onChange,
  showOutlines,
}: {
  imageUrl: string;
  space: PhotoSpace;
  box: BoundingBox;
  onChange: (box: BoundingBox) => void;
  showOutlines: boolean;
}) {
  return (
    <QuadEditor
      imageUrl={imageUrl}
      space={space}
      boxes={[box]}
      selectedIndex={0}
      onSelect={() => {}}
      onChangeBox={(_index, next) => onChange(next)}
      outlines={showOutlines ? "all" : "none"}
    />
  );
}
