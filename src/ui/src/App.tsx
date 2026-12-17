import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { templatesQuery } from "./api/queries";
import { EditableName } from "./components/EditableName";
import { useTemplateRename, type TemplateRename } from "./hooks/useTemplateRename";
import type { Preparation, Runtime } from "./api/preparation";
import { InferenceSettings } from "./components/InferenceSettings";
import { KindPicker } from "./components/KindPicker";
import { LabelsBar } from "./components/LabelsBar";
import { PositionedListingsNote } from "./components/PositionedListingsNote";
import { preparationLabel, marigoldMapsReady } from "./components/preparationLabel";
import { STATUS_CHIP } from "./components/preparationPresentation";
import { RendererPanel } from "./components/RendererPanel";
import { TemplateRail } from "./components/TemplateRail";
import { TemplateSheet, TemplateSwitcher } from "./components/TemplateSwitcher";
import { ColourMatrixEditor } from "./editors/ColourMatrixEditor";
import { MARIGOLD_DEFAULTS, PHOTO_WARP_DEFAULTS } from "./editors/rendererDefaults";
import { MarigoldEditor } from "./editors/MarigoldEditor";
import { MultipleEditor } from "./editors/MultipleEditor";
import { SingleEditor } from "./editors/SingleEditor";
import { usePreparationQueue } from "./hooks/usePreparationQueue";
import { useTemplateReadiness } from "./hooks/useTemplateReadiness";
import {
  useTemplateSession,
  type TemplateLoad,
  type TemplateSession,
} from "./hooks/useTemplateSession";
import { SaveState, type SaveStatus } from "./components/ui/SaveState";
import { useIsPhone } from "./phone/usePhone";
import { queryClient, useData } from "./shell/query";
import type {
  PhotoSpace,
  Renderer,
  TemplateConfigState,
  TemplateKind,
  TemplateSummary,
} from "./types";
import { EmptyState, LoadingLine } from "./components/ui/EmptyState";
import { usePageUsable } from "./telemetry/usable";

const KIND_LABELS: Record<TemplateKind, string> = {
  "colour-matrix": "Colour Matrix",
  multiple: "Multiple",
  single: "Single",
};

type CatalogState = "loading" | "ready" | "error";

const NO_TEMPLATES: TemplateSummary[] = [];

function catalogStateOf({
  data,
  error,
}: {
  data: TemplateSummary[] | undefined;
  error: Error | null;
}): CatalogState {
  if (error) return "error";
  return data ? "ready" : "loading";
}

function initialRendererFor(
  type: Renderer["type"],
  stored: Preparation["renderer_settings"][Renderer["type"]] | undefined,
): Renderer {
  if (stored) return { type, config: stored } as Renderer;
  return type === "marigold" ? MARIGOLD_DEFAULTS : PHOTO_WARP_DEFAULTS;
}

function runtimeLimits(runtime: Runtime | null) {
  if (!runtime) return {};
  return {
    limits: {
      num_inference_steps: runtime.max_num_inference_steps,
      ensemble_size: runtime.max_ensemble_size,
    },
  };
}

function marigoldStatusClass(preparing: boolean, preparation: Preparation | null): string {
  if (!preparing && marigoldMapsReady(preparation?.maps)) return STATUS_CHIP.ready;
  return preparation?.latest_job?.phase === "failed" ? STATUS_CHIP.failed : STATUS_CHIP.working;
}

function crumbSummary(selected: TemplateSummary, config: TemplateConfigState | null): string {
  if (config?.kind === "multiple") return "Multiple · " + config.placements.length + " placements";
  if (selected.status !== "calibrated") return selected.status_reason ?? "not calibrated";
  const kindLabel = selected.kind ? KIND_LABELS[selected.kind] : null;
  const colours = selected.colours.length;
  return `${kindLabel ?? "Unknown"} · ${colours} colour${colours === 1 ? "" : "s"}`;
}

const META = "text-md text-ink-soft";

/** `app__header`: the Marigold screenshots find the header by it. */
const HEADER = "app__header flex flex-wrap border-b border-b-divider";

function StatusChip({
  selected,
  config,
  preparationStatus,
  statusClass,
}: {
  selected: TemplateSummary;
  config: TemplateConfigState | null;
  preparationStatus: string;
  statusClass: string;
}) {
  if (config?.renderer.type === "marigold") {
    return <span className={statusClass}>{preparationStatus}</span>;
  }
  if (!config) return null;
  return (
    <span className={selected.status === "calibrated" ? "tag tag-accent-2" : "tag tag-accent"}>
      {selected.status === "calibrated" ? "calibrated" : "needs calibration"}
    </span>
  );
}

function TemplateCrumb({
  selected,
  config,
  preparationStatus,
  statusClass,
  rename,
}: {
  selected: TemplateSummary;
  config: TemplateConfigState | null;
  preparationStatus: string;
  statusClass: string;
  rename: TemplateRename;
}) {
  return (
    <>
      <span className="text-ink-faint">/</span>
      <EditableName
        value={selected.name}
        onCommit={(next) => void rename.commit(next)}
        error={rename.refusal}
        busy={rename.busy}
        label="Template name"
        as="span"
        titleClassName="app__crumb text-base font-semibold"
        inputClassName="min-w-[20ch] px-[8px] py-[2px] text-base font-semibold"
      />
      <StatusChip
        selected={selected}
        config={config}
        preparationStatus={preparationStatus}
        statusClass={statusClass}
      />
      <span className={META}>{crumbSummary(selected, config)}</span>
      {rename.note && (
        <span className={META} role="status">
          {rename.note}
        </span>
      )}
    </>
  );
}

/** The template's save indicator; a conflict shows its message beside the Reload button. */
function TemplateSave({
  save,
  load,
  catalogState,
}: {
  save: SaveStatus;
  load: TemplateLoad;
  catalogState: CatalogState;
}) {
  return <SaveState status={templateStatus(save, load, catalogState)} />;
}

function templateStatus(
  save: SaveStatus,
  load: TemplateLoad,
  catalogState: CatalogState,
): SaveStatus {
  if (save.kind === "conflict") return { kind: "error", message: save.message };
  if (save.kind !== "idle") return save;
  if (load === "error") return { kind: "error", message: "failed to load template config" };
  if (catalogState === "error") return { kind: "error", message: "failed to load templates" };
  return save;
}

interface ChipState {
  config: TemplateConfigState | null;
  preparationStatus: string;
  statusClass: string;
}

interface HeaderProps {
  phone: boolean;
  selected: TemplateSummary | undefined;
  names: readonly string[];
  onSelect: (name: string) => void;
  onOpenTemplates: () => void;
  chip: ChipState;
  session: TemplateSession;
  catalogState: CatalogState;
  rename: TemplateRename;
}

function PhoneHeader({
  selected,
  names,
  onSelect,
  onOpenTemplates,
  chip,
  session,
  catalogState,
  rename,
}: HeaderProps & { selected: TemplateSummary }) {
  return (
    <header className={`${HEADER} mb-3 flex-col items-stretch gap-1 pb-2 phone-landscape:m-0`}>
      <TemplateSwitcher
        names={names}
        selected={selected.name}
        onSelect={onSelect}
        onOpen={onOpenTemplates}
        statusChip={<StatusChip selected={selected} {...chip} />}
        contentsAndSaveState={
          <>
            <span className="m-0 min-h-0 text-sm text-ink-soft">
              {crumbSummary(selected, chip.config)}
            </span>
            <span className="app__status m-0 min-h-0 text-sm">
              <TemplateSave save={session.save} load={session.load} catalogState={catalogState} />
            </span>
          </>
        }
      />
      {rename.note && (
        <span className={META} role="status">
          {rename.note}
        </span>
      )}
      {session.save.kind === "conflict" && (
        <button onClick={session.reload}>Reload template</button>
      )}
    </header>
  );
}

function CalibratorHeader(props: HeaderProps) {
  const { phone, selected, chip, session, catalogState, rename } = props;
  if (phone && selected) return <PhoneHeader {...props} selected={selected} />;
  return (
    <header className={`${HEADER} mb-4 items-baseline gap-3 pb-3`}>
      <h1 className="text-xl m-0">Mockup Templates</h1>
      {selected && <TemplateCrumb selected={selected} {...chip} rename={rename} />}

      <div className="ml-auto flex items-center gap-2 text-xs [@media(max-width:600px)]:ml-0">
        <p className="app__status">
          <TemplateSave save={session.save} load={session.load} catalogState={catalogState} />
        </p>
        {session.save.kind === "conflict" && (
          <button onClick={session.reload}>Reload template</button>
        )}
      </div>
    </header>
  );
}

function unsavedLabelsFailure({ save, config, saved }: TemplateSession): string | null {
  if (save.kind !== "error" && save.kind !== "conflict") return null;
  const waiting = JSON.stringify(config?.labels) !== JSON.stringify(saved?.labels);
  return waiting ? save.message : null;
}

function CatalogStatus({ catalogState }: { catalogState: CatalogState }) {
  if (catalogState === "loading") return <LoadingLine>Loading templates…</LoadingLine>;
  if (catalogState === "error") {
    return <p role="alert">Could not load templates. Reload to try again.</p>;
  }
  return <EmptyState>No templates yet: add a folder of photos under mockup-templates/.</EmptyState>;
}

interface TemplateEditorProps {
  templateName: string;
  config: TemplateConfigState;
  session: TemplateSession;
  space: PhotoSpace | null;
  colours: string[];
  knownColours: string[];
  design: string;
  onDesignChange: (design: string) => void;
  rendererControls: ReactNode;
}

function TemplateEditor({
  templateName,
  config,
  session,
  colours,
  knownColours,
  ...shared
}: TemplateEditorProps) {
  const { preparation } = session;
  const common = { ...shared, templateName, onChange: session.update };
  if (config.renderer.type === "marigold") {
    const recovery = preparation?.maps.reason === "photo_changed";
    return (
      <MarigoldEditor
        key={templateName}
        {...common}
        config={{ ...config, renderer: config.renderer }}
        colours={colours}
        knownColours={knownColours}
        preparation={preparation}
        calibrationRevision={session.calibrationRevision}
        calibrationLabels={session.calibrationLabels}
        relabelledRevisions={session.relabelledRevisions}
        maskEdits={session.maskEdits}
        onMaskEdits={session.setMaskEdits}
        onPreviewPending={session.setPreviewPending}
        savedConfig={session.saved}
        onPrepare={() => void session.prepare(recovery ? "prepare_again" : "prepare", recovery)}
      />
    );
  }
  if (config.renderer.type !== "photo-warp") return null;
  if (config.kind === "colour-matrix") {
    return (
      <ColourMatrixEditor
        key={templateName}
        {...common}
        config={config}
        colours={colours}
        onApprove={() => void session.approve()}
      />
    );
  }
  if (config.kind === "multiple") {
    return (
      <MultipleEditor key={templateName} {...common} config={config} knownColours={knownColours} />
    );
  }
  return <SingleEditor key={templateName} {...common} config={config} />;
}

export function CalibratorPage() {
  const preparationJobs = usePreparationQueue();
  const rendererCache = useRef<Record<string, Partial<Record<Renderer["type"], Renderer>>>>({});
  const [chosen, setTemplateName] = useState<string | null>(null);
  const [design, setDesign] = useState("bundled-grid");
  const isPhone = useIsPhone();
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const catalog = useData(templatesQuery);
  const templates = catalog.data ?? NO_TEMPLATES;
  // The first template until the seller picks one.
  const templateName = chosen ?? templates[0]?.name ?? null;
  const { refetch: refreshTemplates } = catalog;
  const catalogState = catalogStateOf(catalog);

  const session = useTemplateSession(templateName, { onCatalogChanged: refreshTemplates });
  const { config, preparation, preparing, save, update: setConfig, reloadPreparation } = session;
  usePageUsable(templateName === null ? catalogState === "ready" : session.load === "ready");
  const rename = useTemplateRename(templateName, session.flush, (newName) => {
    queryClient.setQueryData(templatesQuery.queryKey, (current = NO_TEMPLATES) =>
      current.map((t) => (t.name === templateName ? { ...t, name: newName } : t)),
    );
    setTemplateName(newName);
    void refreshTemplates();
  });

  const mapState = preparation?.maps.state;
  useEffect(() => {
    if (mapState) void refreshTemplates();
  }, [mapState, refreshTemplates]);

  const switchRenderer = (type: Renderer["type"]) => {
    if (!config || !templateName || type === config.renderer.type) return;
    const cache = rendererCache.current[templateName] ?? {};
    cache[config.renderer.type] = config.renderer;
    rendererCache.current[templateName] = cache;
    const renderer = cache[type] ?? initialRendererFor(type, preparation?.renderer_settings[type]);
    setConfig({ ...config, renderer });
  };
  const queueKey = preparationJobs
    .filter((job) => job.template === templateName)
    .map((job) => job.id + job.phase)
    .join(",");
  const previousQueueKey = useRef(queueKey);
  useEffect(() => {
    if (previousQueueKey.current !== queueKey) reloadPreparation();
    previousQueueKey.current = queueKey;
  }, [queueKey, reloadPreparation]);
  const railFacts = useTemplateReadiness(templates, templateName, preparationJobs);
  const railTemplates = useMemo(
    () =>
      templates.map((template) =>
        preparation?.template === template.name
          ? { ...template, maps: preparation.maps }
          : { ...template, maps: railFacts[template.name] ?? template.maps ?? null },
      ),
    [templates, preparation, railFacts],
  );
  const selected = templates.find((t) => t.name === templateName);
  const rendererControls =
    config && templateName ? (
      <RendererPanel
        renderer={config.renderer}
        onRendererChange={switchRenderer}
        preparation={preparation}
        onPrepare={(action, recovery) => void session.prepare(action, recovery)}
        onCancel={() => void session.cancelPreparation()}
        pending={preparing}
        error={session.preparationError}
        settings={(runtime) =>
          config.renderer.type === "marigold" ? (
            <InferenceSettings
              templateName={templateName}
              value={config.renderer.config.inference}
              capabilityKnown={Boolean(runtime)}
              {...runtimeLimits(runtime)}
              onSave={(inference) => {
                if (config.renderer.type === "marigold")
                  setConfig({
                    ...config,
                    renderer: {
                      ...config.renderer,
                      config: { ...config.renderer.config, inference },
                    },
                  });
              }}
            />
          ) : null
        }
      />
    ) : null;

  const knownColours = useMemo(
    () => [...new Set(templates.flatMap((t) => t.colours))].filter(Boolean).sort(),
    [templates],
  );
  const knownLabels = useMemo(() => templates.flatMap((t) => t.labels), [templates]);
  const isMarigold = config?.renderer.type === "marigold";
  const preparationStatus = preparing ? "Preparing" : preparationLabel(preparation);
  const templateNames = useMemo(() => templates.map((t) => t.name), [templates]);
  const chipProps = {
    config,
    preparationStatus,
    statusClass: marigoldStatusClass(preparing, preparation),
  };
  const rail = (onSelect: (name: string) => void) => (
    <TemplateRail
      templates={railTemplates}
      selectedPreparationStatus={isMarigold ? preparationStatus : null}
      selected={templateName}
      onSelect={onSelect}
      jobs={preparationJobs}
    />
  );

  const space: PhotoSpace | null =
    selected?.width && selected.height ? [selected.width, selected.height] : null;

  return (
    <div
      className={`app mg-frame min-h-[100vh] max-[600px]:flex-col ${isMarigold ? "mg-app" : ""}`}
    >
      <CalibratorHeader
        phone={isPhone}
        selected={selected}
        names={templateNames}
        onSelect={setTemplateName}
        onOpenTemplates={() => setSheetOpen(true)}
        chip={chipProps}
        session={session}
        catalogState={catalogState}
        rename={rename}
      />

      <div className="app__workbench">
        {!isPhone && rail(setTemplateName)}
        {isPhone && sheetOpen && templateName && (
          <TemplateSheet selected={templateName} rename={rename} onClose={closeSheet}>
            {rail((name) => {
              setTemplateName(name);
              closeSheet();
            })}
          </TemplateSheet>
        )}

        <div className="app__workspace">
          {!templateName && <CatalogStatus catalogState={catalogState} />}
          {templateName && session.load !== "ready" && (
            <p role={session.load === "error" ? "alert" : "status"}>
              {session.load === "error"
                ? (session.loadError ??
                  "Could not load template configuration. Reload to try again.")
                : "Loading template..."}
            </p>
          )}
          {templateName && session.load === "ready" && !config && (
            <KindPicker
              key={templateName}
              templateName={templateName}
              onAssigned={() => {
                session.reload();
                refreshTemplates();
              }}
            />
          )}
          {templateName && session.load === "ready" && config && (
            <PositionedListingsNote
              templateName={templateName}
              savedAt={save.kind === "saved" ? (save.savedAt ?? null) : null}
            />
          )}
          {templateName && session.load === "ready" && config && (
            <LabelsBar
              key={templateName}
              saved={session.saved?.labels ?? []}
              draft={config.labels}
              catalogLabels={knownLabels}
              failure={unsavedLabelsFailure(session)}
              onChange={(labels) => setConfig({ ...config, labels })}
            />
          )}
          {templateName && session.load === "ready" && config && (
            <TemplateEditor
              templateName={templateName}
              config={config}
              session={session}
              space={space}
              colours={selected?.colours ?? []}
              knownColours={knownColours}
              design={design}
              onDesignChange={setDesign}
              rendererControls={rendererControls}
            />
          )}
        </div>
      </div>
    </div>
  );
}
