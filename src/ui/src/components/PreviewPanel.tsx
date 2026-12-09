import { useCallback, useEffect, useRef, useState } from "react";
import { renderPreview } from "../api/calibrator";
import { useIsPhone } from "../phone/usePhone";
import { Lightbox } from "./Lightbox";
import { previewProgress, type PreviewResult } from "./previewProgress";

type PreviewBody = Parameters<typeof renderPreview>[1];

export interface PreviewJob {
  /** The colour for a colour matrix, else the template name; the lightbox keys on it. */
  id: string;
  label: string;
  body: PreviewBody;
}

interface Props {
  fullQuality?: boolean;
  reference?: string;
  blocked?: string | null;
  prepareLabel?: string;
  onPrepare?: () => void;
  identity?: string;
  templateName: string;
  jobs: PreviewJob[];
  design: string;
  active: boolean;
  onApprove?: () => void;
}

/** What one press of Render asked for; a later edit makes a new one. */
type Request = Readonly<{
  key: string;
  templateName: string;
  design: string;
  jobs: readonly PreviewJob[];
}>;

function requestKey(templateName: string, design: string, jobs: PreviewJob[]): string {
  return `${templateName}|${design}|${JSON.stringify(jobs)}`;
}

function withRendered(current: PreviewResult | null, key: string, id: string, url: string) {
  if (current === null || current.key !== key) return current;
  return { ...current, rendered: { ...current.rendered, [id]: url }, done: current.done + 1 };
}

function withFailure(current: PreviewResult | null, key: string) {
  if (current === null || current.key !== key) return current;
  return { ...current, failed: current.failed + 1 };
}

type Cancel = () => void;

function runRequest(
  request: Request,
  report: { onRendered: (id: string, url: string) => void; onFailed: () => void },
): Cancel {
  let cancelled = false;

  void (async () => {
    for (const job of request.jobs) {
      if (cancelled) return;
      try {
        const url = await renderPreview(request.templateName, job.body, request.design, "full");
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        report.onRendered(job.id, url);
      } catch {
        if (cancelled) return;
        report.onFailed();
      }
    }
  })();

  return () => {
    cancelled = true;
  };
}

function ProgressCount({
  asked,
  colours,
  done,
}: {
  asked: number | null;
  colours: number;
  done: number;
}) {
  if (asked !== null) return <span className="font-semibold">{`${done} / ${asked}`}</span>;
  return (
    <span className="text-accent-700">
      {colours === 1 ? "not rendered yet" : `${colours} colours, not rendered yet`}
    </span>
  );
}

function BlockedNotice({
  blocked,
  prepareLabel,
  onPrepare,
}: {
  blocked: string;
  prepareLabel: string;
  onPrepare: (() => void) | undefined;
}) {
  return (
    <div className="flex min-h-[320px] flex-col items-start justify-center gap-3 p-4">
      <p className="m-0 text-md" role="status">
        {blocked}
      </p>
      {onPrepare && (
        <button type="button" className="btn btn-primary" onClick={onPrepare}>
          {prepareLabel}
        </button>
      )}
    </div>
  );
}

function PreviewTile({
  label,
  url,
  onOpen,
}: {
  label: string;
  url: string | undefined;
  onOpen: () => void;
}) {
  return (
    <figure className="m-0 w-[140px] text-center [&_img]:w-full [&_img]:rounded-md [&_img]:block [.preview-grid--single_&]:w-auto phone:[.preview-grid\_\_tiles_&]:w-auto preview-grid__tile">
      {url ? (
        <button
          type="button"
          className="preview-grid__open relative block w-full cursor-zoom-in overflow-hidden rounded-md [border:none] [background:none] p-0 [&_img]:block [&_img]:w-full [&_img]:rounded-md"
          onClick={onOpen}
          title="Open at full size"
        >
          <img src={url} alt={label} />
        </button>
      ) : (
        <div className="aspect-square w-full rounded-md bg-neutral-200" />
      )}
      <figcaption>{label}</figcaption>
    </figure>
  );
}

/** `.btn` alone is transparent in this design system, so the quiet button is `btn-secondary`. */
/** The head's buttons; a phone gives them the row, a finger's height each. */
const ACTION = "phone:min-h-[44px] phone:flex-1";

function renderButtonClass(stale: boolean, approvable: boolean): string {
  if (stale) return `btn btn-danger ${ACTION}`;
  return approvable ? `btn btn-secondary ${ACTION}` : `btn btn-primary ${ACTION}`;
}

export function PreviewPanel({
  fullQuality,
  reference,
  templateName,
  jobs,
  design,
  active,
  onApprove,
  blocked = null,
  prepareLabel = "Prepare template",
  onPrepare,
  identity = "",
}: Props) {
  const key = requestKey(templateName, design, jobs) + identity;
  const [request, setRequest] = useState<Request | null>(null);
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [actualSize, setActualSize] = useState(false);
  const urlsRef = useRef<string[]>([]);
  const verb = useIsPhone() ? "Tap" : "Click";

  // Never per tile: that would pull an image out from under one still on screen.
  const revokeAll = useCallback(() => {
    for (const url of urlsRef.current) URL.revokeObjectURL(url);
    urlsRef.current = [];
  }, []);
  useEffect(() => revokeAll, [revokeAll]);

  const start = useCallback(() => {
    revokeAll();
    setOpen(null);
    setResult({ key, rendered: {}, done: 0, failed: 0 });
    setRequest({ key, templateName, design, jobs });
  }, [key, templateName, design, jobs, revokeAll]);

  // Adjusted during render, not in an effect, so the panel never paints the
  // empty state it is about to replace. `request` only goes from null to set,
  // so there are no earlier blobs to revoke.
  if (active && request === null && !blocked) {
    setRequest({ key, templateName, design, jobs });
    setResult({ key, rendered: {}, done: 0, failed: 0 });
  }

  useEffect(() => {
    if (request === null || request.key !== key || blocked) return;
    return runRequest(request, {
      onRendered: (id, url) => {
        urlsRef.current.push(url);
        setResult((current) => withRendered(current, request.key, id, url));
      },
      onFailed: () => setResult((current) => withFailure(current, request.key)),
    });
  }, [request, key, blocked]);

  const { rendered, done, failed, stale, complete, approvable } = previewProgress(
    request,
    result,
    key,
  );

  const items = (request?.jobs ?? [])
    .map((job) => ({ id: job.id, label: job.label, url: rendered[job.id] }))
    .filter((item): item is { id: string; label: string; url: string } => Boolean(item.url));
  const openIndex = open === null ? -1 : items.findIndex((item) => item.id === open);

  return (
    <section
      className={`preview-grid flex flex-col gap-3 p-3 [&[hidden]]:hidden ${jobs.length === 1 ? "preview-grid--single" : ""}`}
      hidden={!active}
    >
      {blocked && (
        <BlockedNotice blocked={blocked} prepareLabel={prepareLabel} onPrepare={onPrepare} />
      )}
      <div className="preview-grid__head flex flex-wrap items-center gap-2 text-xs">
        <ProgressCount asked={request?.jobs.length ?? null} colours={jobs.length} done={done} />
        {request !== null && !complete && !stale && !blocked && (
          <span className="text-accent-700">rendering at full size…</span>
        )}
        {fullQuality && complete && <span className="text-accent-700">Full quality</span>}
        {failed > 0 && (
          <span className="text-accent-700">
            {`${failed} ${failed === 1 ? "preview" : "previews"} failed to render`}
          </span>
        )}
        <div className="preview-grid__actions ml-auto flex gap-2 phone:flex-[1_1_100%]">
          <button
            type="button"
            className={renderButtonClass(stale, approvable)}
            disabled={!!blocked}
            onClick={start}
          >
            {request === null ? "Render preview" : "Re-render"}
          </button>
          {onApprove && (
            <button
              type="button"
              className={`btn ${approvable ? "btn-primary" : "btn-secondary"} ${ACTION}`}
              onClick={onApprove}
            >
              Approve &amp; mark calibrated
            </button>
          )}
        </div>
      </div>

      {request === null ? (
        <p className="m-0 max-w-[60ch] text-sm leading-[1.5] text-ink-soft">
          Full-size renders, through the same pipeline <code>apply</code>
          {` uses — a few seconds each, which is why they are asked for rather than assumed. ${verb} one to see it large.`}
        </p>
      ) : (
        <div className="[.preview-grid--single_&]:grid-cols-[1fr] grid grid-cols-[repeat(4,_1fr)] gap-2 phone:grid phone:grid-cols-[repeat(2,_minmax(0,_1fr))] phone:gap-2 phone:[.preview-grid--single_&]:grid-cols-[minmax(0,_1fr)] phone:[&_figcaption]:wrap-anywhere phone:[&_figcaption]:text-sm">
          {request.jobs.map((job) => (
            <PreviewTile
              key={job.id}
              label={job.label}
              url={rendered[job.id]}
              onOpen={() => setOpen(job.id)}
            />
          ))}
        </div>
      )}

      {fullQuality && request !== null && (
        <>
          <p className="hint m-0 [.mg-app_&]:mt-3">{`Full-size renders. ${verb} an image to see it large.`}</p>
          {reference && <p className="hint m-0 [.mg-app_&]:mt-3">{reference}</p>}
        </>
      )}

      {openIndex >= 0 && (
        <Lightbox
          items={items}
          index={openIndex}
          actualSize={actualSize}
          onActualSizeChange={setActualSize}
          onIndexChange={(next) => setOpen(items[next]?.id ?? null)}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}
