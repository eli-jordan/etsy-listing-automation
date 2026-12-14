import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  createGraphicComponent,
  listGraphicComponents,
  type ComponentSummary,
} from "../api/layers";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState, LoadingLine } from "../components/ui/EmptyState";
import { ErrorText } from "../components/ui/ErrorText";
import { PageHead } from "../components/ui/PageHead";
import { pictureLoader } from "../layers/editor/assets";
import { ComponentPreview } from "../layers/editor/panel/ComponentPreview";
import { useAssetVersion } from "../layers/editor/assetVersion";
import { useData } from "../shell/query";
import {
  componentLibraryKey,
  detachAndDelete,
  refreshComponents,
} from "./components/componentFiles";
import { ComponentEditorDialog } from "./components/ComponentEditorDialog";
import "../layers/editor/chrome.css";

export function GraphicComponentsPage() {
  const library = useData({
    queryKey: componentLibraryKey,
    queryFn: listGraphicComponents,
    meta: { refresh: "page" },
  });
  const navigate = useNavigate();
  const { id } = useParams();
  const [deleting, setDeleting] = useState<ComponentSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const version = useAssetVersion();
  const load = useMemo(() => pictureLoader({}, version), [version]);
  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHead
        title="Graphic components"
        meta="Reusable pieces for your listing images"
        actions={
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const created = await createGraphicComponent();
                refreshComponents();
                navigate(`/graphic-components/${encodeURIComponent(created.component.id)}`);
              })
            }
          >
            New component
          </button>
        }
      />
      {(error || library.error) && <ErrorText>{error || library.error?.message}</ErrorText>}
      {library.isPending && <LoadingLine>Loading graphic components…</LoadingLine>}
      {library.data?.length === 0 && (
        <EmptyState title="No graphic components yet">
          Create a component to reuse on your listing images.
        </EmptyState>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
        {library.data?.map((row) => (
          <article
            key={row.component.id}
            className="overflow-hidden rounded-md border border-divider bg-surface"
          >
            <div className="flex h-[180px] items-center justify-center bg-neutral-200">
              <ComponentPreview component={row.component} load={load} />
            </div>
            <div className="flex flex-col gap-2 p-4">
              <strong>{row.component.name}</strong>
              <span className="text-sm text-ink-soft">
                {row.variable_count} variables · Used on {row.usage_count} images
              </span>
              <div className="flex items-center justify-between">
                <Link
                  className="btn btn-secondary"
                  to={`/graphic-components/${encodeURIComponent(row.component.id)}`}
                >
                  Edit
                </Link>
                <button
                  type="button"
                  className="btn-icon"
                  aria-label={`Delete ${row.component.name}`}
                  disabled={busy}
                  onClick={() => setDeleting(row)}
                >
                  <TrashIcon aria-hidden="true" />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
      {deleting && (
        <ConfirmDialog
          title={`Delete ${deleting.component.name}?`}
          confirmLabel="Delete component"
          danger
          confirmDisabled={busy}
          onCancel={() => {
            if (!busy) setDeleting(null);
          }}
          onConfirm={() =>
            void act(async () => {
              await detachAndDelete(deleting.component);
              setDeleting(null);
            })
          }
        >
          <p>
            Used on {deleting.usage_count} images. Each copy becomes a group of independent parts
            and keeps its appearance.
          </p>
          {error && <ErrorText>{error}</ErrorText>}
        </ConfirmDialog>
      )}
      {id && <ComponentEditorDialog key={id} id={id} />}
    </>
  );
}
