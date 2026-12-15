import { InfoIcon } from "@phosphor-icons/react/dist/csr/Info";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  type ComponentSummary,
  createGraphicComponent,
  listGraphicComponents,
} from "../api/layers";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState, LoadingLine } from "../components/ui/EmptyState";
import { ErrorText } from "../components/ui/ErrorText";
import { PageHead } from "../components/ui/PageHead";
import { errorMessage } from "../errors";
import type { LoadImage } from "../layers/core/build";
import { pictureLoader } from "../layers/editor/assets";
import { useAssetVersion } from "../layers/editor/assetVersion";
import { ComponentPreview } from "../layers/editor/panel/ComponentPreview";
import { Pictures } from "../layers/editor/panel/pictures";
import { plural } from "../layers/editor/plural";
import { loadFailure, useData } from "../shell/query";
import { ICON, ROW } from "./batches/ui";
import { ComponentEditorDialog } from "./components/ComponentEditorDialog";
import { detachAndDelete, libraryKey } from "./components/componentFiles";
import { usePreviewImage } from "./components/usePreviewImage";

const THUMBNAIL = { width: 268, height: 176 };
const editorPath = (id: string) => `/graphic-components/${encodeURIComponent(id)}`;

/** The shop's graphic components, and over them the editor of the one the address names. */
export function GraphicComponentsPage() {
  const library = useData({
    queryKey: libraryKey,
    queryFn: listGraphicComponents,
    meta: { refresh: "page" },
  });
  const { id } = useParams();
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState<ComponentSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [failed, setFailed] = useState("");
  const preview = usePreviewImage();
  const { assets } = preview.data;
  const version = useAssetVersion();
  const load = useMemo(() => pictureLoader(assets, version), [assets, version]);
  const error = failed || loadFailure(library);
  const rows = library.data ?? [];

  const create = async () => {
    setCreating(true);
    setFailed("");
    try {
      const { component } = await createGraphicComponent();
      navigate(editorPath(component.id));
      void library.refetch();
    } catch (reason) {
      setFailed(errorMessage(reason, "Could not create a component"));
    }
    setCreating(false);
  };

  return (
    <>
      <PageHead
        title="Graphic components"
        {...(library.data ? { meta: plural(rows.length, "component") } : {})}
        actions={
          <button
            type="button"
            className="btn btn-primary"
            disabled={creating}
            onClick={() => void create()}
          >
            <PlusIcon weight="bold" aria-hidden="true" />
            New component
          </button>
        }
      />
      {error && <ErrorText>{error}</ErrorText>}
      {library.isPending && <LoadingLine>Loading graphic components…</LoadingLine>}
      {library.data?.length === 0 && (
        <EmptyState title="No graphic components yet">
          Create one to reuse a badge, a caption or a frame on your listing images.
        </EmptyState>
      )}
      <Pictures value={preview.data}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
          {rows.map((row) => (
            <ComponentCard
              key={row.component.id}
              row={row}
              load={load}
              onDelete={() => setDeleting(row)}
            />
          ))}
        </div>
      </Pictures>
      {rows.length > 0 && (
        <p className={`text-sm text-ink-soft ${ROW} mt-3`}>
          <InfoIcon className={ICON} aria-hidden="true" />
          Add a component to an image from the image editor’s toolbar (L). Each copy stays linked:
          change the component here and every image follows.
        </p>
      )}
      {deleting && <DeleteComponent row={deleting} onClose={() => setDeleting(null)} />}
      {id && <ComponentEditorDialog key={id} id={id} />}
    </>
  );
}

const usedOn = (count: number) =>
  count === 0 ? "Not used yet" : `Used on ${plural(count, "image")}`;

function ComponentCard({
  row: { component, variable_count, usage_count },
  load,
  onDelete,
}: {
  row: ComponentSummary;
  load: LoadImage;
  onDelete: () => void;
}) {
  const open = editorPath(component.id);
  return (
    <article
      aria-label={component.name}
      className="flex flex-col overflow-hidden rounded-lg border border-divider bg-surface hover:border-ink-40 hover:[box-shadow:var(--shadow-sm)]"
    >
      <Link
        to={open}
        aria-label={`Open ${component.name}`}
        className="grid h-[176px] place-items-center overflow-hidden text-sm text-ink-faint no-underline [background:radial-gradient(circle_at_50%_60%,var(--color-neutral-100),transparent_70%),var(--color-neutral-200)]"
      >
        {component.elements.length === 0 ? (
          "Empty"
        ) : (
          <ComponentPreview component={component} load={load} box={THUMBNAIL} margin={14} />
        )}
      </Link>
      <div className="flex flex-col gap-[2px] p-3">
        <span className="text-base font-bold">{component.name}</span>
        <span className="text-sm text-ink-soft">
          {plural(variable_count, "variable")} · {usedOn(usage_count)}
        </span>
      </div>
      <div className="flex items-center justify-between border-t border-t-divider px-3 py-2">
        <Link className="btn btn-secondary" to={open}>
          Edit
        </Link>
        <button
          type="button"
          className="btn-icon"
          title="Delete"
          aria-label={`Delete ${component.name}`}
          onClick={onDelete}
        >
          <TrashIcon size={17} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

function DeleteComponent({ row, onClose }: { row: ComponentSummary; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await detachAndDelete(row.component.id);
      onClose();
    } catch (reason) {
      setError(`Nothing was deleted: ${errorMessage(reason)}`);
      setBusy(false);
    }
  };
  return (
    <ConfirmDialog
      title={`Delete ${row.component.name}?`}
      confirmLabel="Delete"
      danger
      confirmDisabled={busy}
      onCancel={() => !busy && onClose()}
      onConfirm={() => void confirm()}
    >
      <p>
        {row.usage_count === 0
          ? "It isn’t used on any image yet."
          : `It’s used on ${plural(row.usage_count, "image")}. Those copies become plain elements, so the images look the same but no longer follow the component.`}
      </p>
      {error && <ErrorText>{error}</ErrorText>}
    </ConfirmDialog>
  );
}
