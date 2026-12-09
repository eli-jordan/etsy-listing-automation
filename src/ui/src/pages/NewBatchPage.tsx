import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { FileZipIcon } from "@phosphor-icons/react/dist/csr/FileZip";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  batchQuery,
  refusalOf,
  type Refused,
  stageDesigns,
  stageIntoBatch,
  type StagingDetail,
} from "../api/batches";
import { client, dataOf } from "../api/client";
import { dayMonth } from "../dates";
import { ownedTile } from "../media";
import { useIsPhone } from "../phone/usePhone";
import { loadFailure, useData } from "../shell/query";
import { errorMessage } from "../errors";
import { CELL_TEXT, ROW } from "./batches/ui";

const STEP_TITLE = "text-lg mt-0 mx-0 mb-1";
const STEP_NOTE = "mt-0 mx-0 mb-3";

const DROP =
  "flex flex-col items-center justify-center gap-2 min-h-[230px] p-6 border-[1.5px] border-dashed rounded-sm bg-neutral-100 text-center cursor-pointer [transition:border-color_0.12s_ease,background_0.12s_ease] hover:border-accent hover:bg-[color-mix(in_srgb,var(--color-accent)_5%,var(--color-neutral-100))] phone:min-h-0 phone:p-0";

const PICK =
  "flex items-center gap-2 p-2 border-[1.5px] border-solid rounded-sm cursor-pointer text-left [font:inherit] hover:border-ink-40 phone:min-h-[64px]";

/** One thing every design must be, ticked. */
function Req({ children }: { children: ReactNode }) {
  return (
    <span className="flex gap-2 text-sm text-ink-muted phone:text-md">
      <CheckCircleIcon className="flex-none w-[16px] h-[16px] mt-[2px] text-accent-2-700" />
      {children}
    </span>
  );
}

function refusedHeading(fileNames: string[]): string {
  const [only] = fileNames;
  return fileNames.length === 1 && only
    ? `${only} was not staged.`
    : "These files were not staged.";
}

function dropTitle(busy: boolean, refused: boolean, phone = false): string {
  if (busy) return "Staging…";
  if (phone) return refused ? "Choose a different ZIP or PNGs" : "Choose a ZIP or PNGs";
  return refused ? "Drop a different ZIP or PNGs" : "Drop a ZIP or PNGs here";
}

/** The upload's busy, refused and error states, shared by a new batch and an add. */
function useStaging(handed: Refused | null) {
  const navigate = useNavigate();
  const [refused, setRefused] = useState<Refused | null>(handed);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function stage(files: File[], request: (files: File[]) => Promise<StagingDetail>) {
    if (files.length === 0 || busy) return;
    setBusy(true);
    setError("");
    request(files)
      .then((session) => navigate(`/batches/staging/${session.id}`))
      .catch((exc: unknown) => {
        setBusy(false);
        const refusal = refusalOf(exc, files);
        if (refusal) setRefused(refusal);
        else setError(errorMessage(exc, "The designs could not be staged."));
      });
  }

  return { refused, error, busy, stage };
}

function PageError({ error }: { error: string }) {
  if (!error) return null;
  return (
    <p className="app__status" role="alert">
      {error}
    </p>
  );
}

function DesignsStep({
  heading,
  cap,
  refused,
  busy,
  disabled,
  onFiles,
  children,
}: {
  heading: string;
  cap: string;
  refused: Refused | null;
  busy: boolean;
  disabled: boolean;
  onFiles: (files: File[]) => void;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const isPhone = useIsPhone();

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    onFiles(Array.from(event.dataTransfer.files));
  }

  return (
    <section>
      <h2 className={STEP_TITLE}>{heading}</h2>
      <p className={`text-ink-soft text-sm ${STEP_NOTE}`}>
        One ZIP, or any number of loose PNGs. {cap}
      </p>

      {refused && (
        <div
          className="dv-callout dv-callout--blocked"
          style={{ marginBottom: "var(--space-3)" }}
          role="alert"
        >
          <WarningCircleIcon className="dv-callout__icon" />
          <div>
            <strong>{refusedHeading(refused.fileNames)}</strong>
            <div>{refused.message}</div>
            <div className="dv-callout__remedy">{refused.remedy}</div>
          </div>
        </div>
      )}

      <div
        className={`${DROP} ${refused ? "border-[color-mix(in_srgb,var(--color-danger)_55%,transparent)]" : "border-ink-32"}`}
        role="button"
        tabIndex={0}
        aria-disabled={disabled}
        onClick={() => input.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") input.current?.click();
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
      >
        <FileZipIcon className="size-[36px] text-accent-600" />
        <span className="font-heading text-lg">{dropTitle(busy, refused !== null, isPhone)}</span>
        <span className="text-sm text-ink-soft">
          Kittl exports work as they are. Every PNG in the ZIP, in any folder, becomes a design.
        </span>
        <span className={`${ROW} mt-1`}>
          <button
            type="button"
            className={`btn ${isPhone ? "btn-primary" : "btn-secondary"} phone:min-h-[48px] phone:py-0 phone:px-6 phone:text-base`}
            disabled={disabled}
          >
            {isPhone ? "Choose files" : "Choose files…"}
          </button>
        </span>
        <input
          ref={input}
          type="file"
          accept=".png,.zip,image/png,application/zip"
          multiple
          hidden
          aria-label="Design files"
          onChange={(event) => {
            onFiles(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
      </div>

      <div className="grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-2 mt-3 phone:grid-cols-[minmax(0,_1fr)] phone:gap-2 phone-landscape:grid-cols-[repeat(2,_minmax(0,_1fr))]">
        <Req>PNG with a transparent background</Req>
        {children}
        <Req>Not both a ZIP and loose PNGs, and never more than one ZIP</Req>
      </div>
    </section>
  );
}

/** `/batches/new` starts a batch; `/batches/:id/add` adds designs to batch `id`. */
export function NewBatchPage() {
  const { id } = useParams();
  return id === undefined ? <NewBatch /> : <AddDesigns batchId={id} />;
}

function NewBatch() {
  const [params] = useSearchParams();
  const handed = (useLocation().state as { refused?: Refused } | null)?.refused ?? null;
  const read = useData({
    queryKey: ["listing-templates"],
    queryFn: () => dataOf(client.GET("/api/listing-templates")),
  });
  const templates = read.data ?? null;
  const [picked, setChosen] = useState(params.get("template") ?? "");
  // The first template when the one picked (or named in the address) isn't there.
  const chosen =
    !templates || templates.some((t) => t.name === picked) ? picked : (templates[0]?.name ?? "");
  const { refused, error, busy, stage } = useStaging(handed);

  const template = templates?.find((t) => t.name === chosen);
  const minimum = template?.design_minimum;

  return (
    <>
      <div className="page-head">
        <Link className="page-head__crumb" to="/batches">
          Batches
        </Link>
        <span className="page-head__sep">/</span>
        <h1 className="page-head__title">New batch</h1>
      </div>

      <PageError error={error || (read.error ? "Could not load listing templates" : "")} />

      <div className="grid gap-6 max-w-[980px]">
        <section>
          <h2 className={STEP_TITLE}>1. Listing template</h2>
          <p className={`text-ink-soft text-sm ${STEP_NOTE}`}>
            Every design in this batch gets the same product settings.
          </p>
          <div
            className="grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-2 phone:grid-cols-[minmax(0,_1fr)] phone-landscape:grid-cols-[repeat(2,_minmax(0,_1fr))]"
            role="radiogroup"
            aria-label="Listing template"
          >
            {(templates ?? []).map((t) => (
              <button
                key={t.name}
                type="button"
                role="radio"
                aria-checked={t.name === chosen}
                className={`${PICK} ${t.name === chosen ? "border-accent [background:color-mix(in_srgb,_var(--color-accent)_7%,_var(--color-neutral-100))]" : "border-divider [background:var(--color-neutral-100)]"}`}
                onClick={() => setChosen(t.name)}
              >
                {t.media[0] !== undefined && (
                  <img
                    className="w-[48px] h-[48px] object-cover rounded-sm flex-none"
                    src={ownedTile(t.media[0], { kind: "listing-template", name: t.name })}
                    alt=""
                  />
                )}
                <span className={CELL_TEXT}>
                  <span className="font-bold text-md">{t.name}</span>
                  <span className="text-sm text-ink-soft">
                    {t.garment} · {t.colour_count} colours
                  </span>
                </span>
              </button>
            ))}
          </div>
          {templates !== null && templates.length === 0 && (
            <p className={`text-sm text-ink-soft ${STEP_NOTE}`}>
              There are no listing templates yet. Open a finished listing and choose Save as listing
              template.
            </p>
          )}
        </section>

        <DesignsStep
          heading="2. Designs"
          cap="Up to 25 designs per batch."
          refused={refused}
          busy={busy}
          disabled={!chosen || busy}
          onFiles={(files) => chosen && stage(files, (picked) => stageDesigns(chosen, picked))}
        >
          {minimum && template && (
            <Req>
              At least {minimum.width} × {minimum.height} px (90% of the {template.garment} print
              area)
            </Req>
          )}
        </DesignsStep>
      </div>
    </>
  );
}

/** The batch's own frozen template decides the product, so there is nothing to pick. */
function AddDesigns({ batchId }: { batchId: string }) {
  const navigate = useNavigate();
  const read = useData(batchQuery(batchId));
  const { refused, error, busy, stage } = useStaging(null);
  // An add already staging goes on where it was.
  const pending = read.data?.pending_add;
  const batch = pending ? null : (read.data ?? null);
  useEffect(() => {
    if (pending) navigate(`/batches/staging/${encodeURIComponent(pending)}`, { replace: true });
  }, [pending, navigate]);

  return (
    <>
      <div className="page-head">
        <Link className="page-head__crumb" to="/batches">
          Batches
        </Link>
        <span className="page-head__sep">/</span>
        {batch && (
          <>
            <Link className="page-head__crumb" to={`/batches/${encodeURIComponent(batch.id)}`}>
              {batch.label}
            </Link>
            <span className="page-head__sep">/</span>
          </>
        )}
        <h1 className="page-head__title">Add designs</h1>
      </div>

      <PageError error={error || loadFailure(read)} />

      {batch && (
        <div className="grid gap-6 max-w-[980px]">
          <p className="text-sm text-ink-soft">
            New listings join <strong>{batch.label}</strong> and use its copy of{" "}
            <strong>{batch.listing_template}</strong>, frozen {dayMonth(new Date(batch.created_at))}
            .
          </p>
          <DesignsStep
            heading="Designs"
            cap="Up to 25 designs per upload."
            refused={refused}
            busy={busy}
            disabled={busy}
            onFiles={(files) => stage(files, (picked) => stageIntoBatch(batchId, picked))}
          />
        </div>
      )}
    </>
  );
}
