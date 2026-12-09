import { CopySimpleIcon } from "@phosphor-icons/react/dist/csr/CopySimple";
import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { type DragEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { refusalOf, stageDesigns } from "../api/batches";
import { client, dataOf } from "../api/client";
import { templatePath } from "../api/listingTemplates";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { queryClient, useData } from "../shell/query";
import { MutedClip } from "../components/MutedClip";
import { TEMPLATE_DELETE_DETAILS, templateDeleteTitle } from "./listingTemplateDelete";
import { mediaKind, mediaLabel, ownedTile, pictureFor } from "../media";
import type { ListingTemplateSummary } from "../types";
import { errorMessage } from "../errors";
import { ICON, QUIET, ROW } from "./batches/ui";

/** The gallery as a fanned stack of prints: the first whole in front (and first in the DOM, so
 * a screen reader meets them in order), the next two fanned behind it. */
const DECK = [
  "z-3",
  "z-2 [transform:translateX(-34px)_rotate(-9deg)_scale(0.92)]",
  "z-1 [transform:translateX(34px)_rotate(9deg)_scale(0.92)]",
];

const CARD =
  "bc-card relative flex flex-col border-solid rounded-sm bg-neutral-100 overflow-hidden [transition:border-color_0.12s_ease,box-shadow_0.12s_ease] hover:border-ink-40 hover:[box-shadow:var(--shadow-sm)]";

/** An icon button at the card's foot: a 44px target on a phone. */
const FOOT_ICON = `${QUIET} phone:grid phone:place-items-center phone:w-[44px] phone:h-[44px] phone:p-0`;
const FOOT_SVG = "flex-none w-[14px] h-[14px] phone:w-[18px] phone:h-[18px]";

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

const ZIP_TYPES = new Set(["application/zip", "application/x-zip-compressed"]);

/** Until the drop, a drag exposes only its items' kinds and types, not their names. */
function dragged(transfer: DataTransfer): { count: number; allPngs: boolean; zip: boolean } {
  const files = Array.from(transfer.items ?? []).filter((item) => item.kind === "file");
  return {
    count: files.length,
    allPngs: files.every((item) => item.type === "image/png"),
    zip: files.length === 1 && ZIP_TYPES.has(files[0]?.type ?? ""),
  };
}

function carryingLabel(carrying: ReturnType<typeof dragged>): string {
  if (carrying.zip) return "a ZIP";
  if (carrying.allPngs) return plural(carrying.count, "PNG", "PNGs");
  return plural(carrying.count, "file", "files");
}

function TemplateCard({
  template,
  onDelete,
  onDropFiles,
}: {
  template: ListingTemplateSummary;
  onDelete: () => void;
  onDropFiles: (files: File[]) => void;
}) {
  const owner = { kind: "listing-template", name: template.name } as const;
  const pricing = template.pricing_plan_name ?? "Prices set per size";
  const encoded = encodeURIComponent(template.name);
  // A depth counter: entering a child fires the card's dragleave before the child's dragenter.
  const [over, setOver] = useState<(ReturnType<typeof dragged> & { depth: number }) | null>(null);

  function enter(event: DragEvent<HTMLElement>) {
    if (!Array.from(event.dataTransfer.types ?? []).includes("Files")) return;
    event.preventDefault();
    const carrying = dragged(event.dataTransfer);
    setOver((current) => ({ ...carrying, depth: (current?.depth ?? 0) + 1 }));
  }

  function leave() {
    setOver((current) =>
      current === null || current.depth <= 1 ? null : { ...current, depth: current.depth - 1 },
    );
  }

  function drop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setOver(null);
    const files = Array.from(event.dataTransfer.files);
    if (files.length > 0) onDropFiles(files);
  }

  const what = over === null ? "" : carryingLabel(over);

  return (
    <article
      className={`${CARD} ${over === null ? "border border-divider" : "border-[1.5px] border-dashed border-accent [box-shadow:var(--shadow-md)]"}`}
      onDragEnter={enter}
      onDragOver={(event) => {
        if (over !== null) event.preventDefault();
      }}
      onDragLeave={leave}
      onDrop={drop}
    >
      <div className="bc-card__gallery relative flex items-center justify-center h-[176px] overflow-hidden [background:radial-gradient(circle_at_50%_60%,var(--color-neutral-100),transparent_70%),var(--color-neutral-200)]">
        {template.media.length === 0 ? (
          <span className="text-sm text-ink-soft">No gallery images</span>
        ) : (
          <div className="relative size-[132px]">
            {template.media.slice(0, 3).map((entry, index) => (
              <span
                key={`${mediaLabel(entry)}-${index}`}
                className={`bc-deck__print absolute inset-0 overflow-hidden bg-neutral-200 border-[3px] border-solid border-[#fff] rounded-sm [box-shadow:var(--shadow-md)] [transform-origin:50%_90%] [&>:is(img,video)]:block [&>:is(img,video)]:w-full [&>:is(img,video)]:h-full [&>:is(img,video)]:object-cover ${DECK[index]}`}
              >
                {mediaKind(entry) === "video" ? (
                  <>
                    {/* Videos have no tile; the clip's first frames are its poster. */}
                    <MutedClip src={pictureFor(entry, null, "full", owner)} />
                    <span
                      className="absolute left-[6px] bottom-[6px] inline-flex items-center justify-center w-[22px] h-[22px] text-[#fff] bg-ink-72 rounded-pill [&>svg]:w-[11px] [&>svg]:h-[11px]"
                      aria-label="Video"
                    >
                      <PlayIcon weight="fill" aria-hidden="true" />
                    </span>
                  </>
                ) : (
                  <img src={ownedTile(entry, owner)} alt="" loading="lazy" />
                )}
              </span>
            ))}
          </div>
        )}
        {template.media.length > 1 && (
          <span className="absolute right-[8px] bottom-[8px] py-[2px] px-[8px] text-xs font-semibold text-text bg-[color-mix(in_srgb,var(--color-neutral-100)_88%,transparent)] border border-solid border-divider rounded-pill">
            {plural(template.media.length, "item", "items")}
          </span>
        )}
      </div>
      <div className="p-3 flex flex-col gap-[2px]">
        <span className="font-bold text-base">{template.name}</span>
        <span className="text-sm text-ink-soft">
          {template.garment} · {plural(template.colour_count, "colour", "colours")} · {pricing}
        </span>
        <span className="text-sm text-ink-soft">
          {plural(template.media.length, "gallery image", "gallery images")} ·{" "}
          {template.batch_count === 0 ? (
            "No batches yet"
          ) : (
            <Link
              className="text-inherit underline [text-underline-offset:2px] [&:hover]:text-text"
              to={`/batches?template=${encoded}`}
            >
              Used by {plural(template.batch_count, "batch", "batches")}
            </Link>
          )}
        </span>
        <span className="text-xs text-ink-faint mt-1 phone:hidden">
          Drop PNGs or a ZIP here to start a batch
        </span>
      </div>
      <div className="flex items-center gap-1 py-2 px-3 border-t border-t-divider">
        <Link
          className="btn btn-secondary phone:min-h-[44px]"
          to={`/batches/new?template=${encoded}`}
        >
          Start batch
        </Link>
        <Link className="btn btn-ghost phone:min-h-[44px]" to={`/listing-templates/${encoded}`}>
          Edit
        </Link>
        <span className="flex-1" />
        <Link
          className={FOOT_ICON}
          title="Clone listing template"
          aria-label={`Clone ${template.name}`}
          to={`/listing-templates/new?from_template=${encoded}`}
        >
          <CopySimpleIcon className={FOOT_SVG} />
        </Link>
        <button
          type="button"
          className={FOOT_ICON}
          title="Delete listing template"
          aria-label={`Delete ${template.name}`}
          onClick={onDelete}
        >
          <TrashIcon className={FOOT_SVG} />
        </button>
      </div>
      {over !== null && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-center p-4 bg-[color-mix(in_srgb,var(--color-accent-100)_92%,transparent)] text-accent-800 cursor-copy">
          <UploadSimpleIcon className="flex-none w-[28px] h-[28px]" />
          <strong className="text-base">Drop to stage {what}</strong>
          <span className="text-sm">
            with {template.name}. You review everything before any listing is created.
          </span>
        </div>
      )}
    </article>
  );
}

export function ListingTemplatesPage() {
  const catalog = useData({
    queryKey: ["listing-templates"],
    queryFn: () => dataOf(client.GET("/api/listing-templates")),
  });
  const templates = catalog.data ?? null;
  const [actionError, setError] = useState("");
  const error = actionError || (catalog.error ? "Could not load listing templates" : "");
  const [deleting, setDeleting] = useState<string | null>(null);
  const navigate = useNavigate();

  function confirmDelete(name: string) {
    setDeleting(null);
    client
      .DELETE("/api/listing-templates/{name}", templatePath(name))
      .then(() => {
        setError("");
        queryClient.setQueryData(["listing-templates"], (rows: ListingTemplateSummary[] = []) =>
          rows.filter((row) => row.name !== name),
        );
      })
      .catch(() => setError(`Could not delete ${name}`));
  }

  function stageOn(name: string, files: File[]) {
    setError("");
    stageDesigns(name, files)
      .then((session) => navigate(`/batches/staging/${session.id}`))
      .catch((exc: unknown) => {
        const refused = refusalOf(exc, files);
        if (refused) {
          navigate(`/batches/new?template=${encodeURIComponent(name)}`, { state: { refused } });
          return;
        }
        setError(errorMessage(exc, "The designs could not be staged."));
      });
  }

  const rows = templates ?? [];

  return (
    <>
      <div className="page-head">
        <h1 className="page-head__title">Listing templates</h1>
        {templates !== null && (
          <span className="page-head__meta">{plural(rows.length, "template", "templates")}</span>
        )}
      </div>

      {error && (
        <p className="app__status" role="alert">
          {error}
        </p>
      )}

      {rows.length > 0 && (
        <div className="grid grid-cols-[repeat(auto-fill,_minmax(290px,_1fr))] gap-4">
          {rows.map((template) => (
            <TemplateCard
              key={template.name}
              template={template}
              onDelete={() => setDeleting(template.name)}
              onDropFiles={(files) => stageOn(template.name, files)}
            />
          ))}
        </div>
      )}

      {templates !== null && (
        <p className={`text-sm text-ink-soft ${ROW} mt-3`}>
          <InfoIcon className={ICON} />
          To make another template, open a finished listing and choose Create listing template.
        </p>
      )}

      {deleting !== null && (
        <ConfirmDialog
          title={templateDeleteTitle(deleting)}
          confirmLabel="Delete"
          details={TEMPLATE_DELETE_DETAILS}
          onConfirm={() => confirmDelete(deleting)}
          onCancel={() => setDeleting(null)}
        />
      )}
    </>
  );
}
