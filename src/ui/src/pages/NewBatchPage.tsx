import { CheckCircleIcon } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { FileZipIcon } from "@phosphor-icons/react/dist/csr/FileZip";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  getBatch,
  stageDesigns,
  stageIntoBatch,
  StagingRefused,
  type BatchDetail,
  type StagingDetail,
  type StagingRefusal,
} from "../api/batches";
import { listListingTemplates } from "../api/listingTemplates";
import { dayMonth } from "../dates";
import { ownedTile } from "../media";
import { useIsPhone } from "../phone/usePhone";
import type { ListingTemplateSummary } from "../types";

export interface Refused extends StagingRefusal {
  fileNames: string[];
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
        if (exc instanceof StagingRefused) {
          setRefused({ ...exc.refusal, fileNames: files.map((file) => file.name) });
        } else setError(exc instanceof Error ? exc.message : "The designs could not be staged.");
      });
  }

  return { refused, error, setError, busy, stage };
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
    <section className="bc-step">
      <h2>{heading}</h2>
      <p className="bc-muted bc-small">One ZIP, or any number of loose PNGs. {cap}</p>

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
        className={refused ? "bc-drop bc-drop--error" : "bc-drop"}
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
        <span className="font-heading text-[20px]">
          {dropTitle(busy, refused !== null, isPhone)}
        </span>
        <span className="bc-small bc-muted">
          Kittl exports work as they are. Every PNG in the ZIP, in any folder, becomes a design.
        </span>
        <span className="bc-row" style={{ marginTop: "var(--space-1)" }}>
          <button
            type="button"
            className={isPhone ? "btn btn-primary" : "btn btn-secondary"}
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
        <span className="bc-req">
          <CheckCircleIcon className="bc-icon" />
          PNG with a transparent background
        </span>
        {children}
        <span className="bc-req">
          <CheckCircleIcon className="bc-icon" />
          Not both a ZIP and loose PNGs, and never more than one ZIP
        </span>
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
  const [templates, setTemplates] = useState<ListingTemplateSummary[] | null>(null);
  const [chosen, setChosen] = useState(params.get("template") ?? "");
  const { refused, error, setError, busy, stage } = useStaging(handed);

  useEffect(() => {
    let current = true;
    listListingTemplates()
      .then((loaded) => {
        if (!current) return;
        setTemplates(loaded);
        setChosen((name) => (loaded.some((t) => t.name === name) ? name : (loaded[0]?.name ?? "")));
      })
      .catch(() => current && setError("Could not load listing templates"));
    return () => {
      current = false;
    };
  }, [setError]);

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

      <PageError error={error} />

      <div className="grid gap-6 max-w-[980px]">
        <section className="bc-step">
          <h2>1. Listing template</h2>
          <p className="bc-muted bc-small">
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
                className={
                  t.name === chosen
                    ? "bc-pick border-accent [background:color-mix(in_srgb,_var(--color-accent)_7%,_var(--color-neutral-100))]"
                    : "bc-pick"
                }
                onClick={() => setChosen(t.name)}
              >
                {t.media[0] !== undefined && (
                  <img
                    src={ownedTile(t.media[0], { kind: "listing-template", name: t.name })}
                    alt=""
                  />
                )}
                <span className="bc-cell__text">
                  <span className="font-bold text-[14px]">{t.name}</span>
                  <span className="text-[12px] text-ink-58">
                    {t.garment} · {t.colour_count} colours
                  </span>
                </span>
              </button>
            ))}
          </div>
          {templates !== null && templates.length === 0 && (
            <p className="bc-small bc-muted">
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
            <span className="bc-req">
              <CheckCircleIcon className="bc-icon" />
              At least {minimum.width} × {minimum.height} px (90% of the {template.garment} print
              area)
            </span>
          )}
        </DesignsStep>
      </div>
    </>
  );
}

/** The batch's own frozen template decides the product, so there is nothing to pick. */
function AddDesigns({ batchId }: { batchId: string }) {
  const navigate = useNavigate();
  const [batch, setBatch] = useState<BatchDetail | null>(null);
  const { refused, error, setError, busy, stage } = useStaging(null);

  useEffect(() => {
    let current = true;
    getBatch(batchId)
      .then((loaded) => {
        if (!current) return;
        if (loaded.pending_add) {
          navigate(`/batches/staging/${encodeURIComponent(loaded.pending_add)}`, { replace: true });
        } else setBatch(loaded);
      })
      .catch((exc: Error) => current && setError(exc.message));
    return () => {
      current = false;
    };
  }, [batchId, navigate, setError]);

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

      <PageError error={error} />

      {batch && (
        <div className="grid gap-6 max-w-[980px]">
          <p className="bc-small bc-muted">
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
