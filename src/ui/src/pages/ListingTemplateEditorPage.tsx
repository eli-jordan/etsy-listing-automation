import { CopySimpleIcon } from "@phosphor-icons/react/dist/csr/CopySimple";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { client, dataOf } from "../api/client";
import { getListingTemplateDraft, templatePath } from "../api/listingTemplates";
import { ActionLink } from "../components/ActionLink";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EditableName } from "../components/EditableName";
import { useAutosave } from "../hooks/useAutosave";
import { useUnsavedWarning } from "../hooks/useUnsavedWarning";
import type { MediaOwner } from "../media";
import type { ListingDetail, ListingTemplateDetail, ListingTemplateSource } from "../types";
import { EditorHead, ListingEditorShell } from "./ListingEditorPage";
import { HeadAlert } from "./editor/HeadAlert";
import { listingTemplateTransport, templateAsListing } from "./editor/listingTemplateDocument";
import { SaveMeta } from "./editor/saveMeta";
import { TEMPLATE_DELETE_DETAILS, templateDeleteTitle } from "./listingTemplateDelete";
import { errorMessage } from "../errors";
import { queryClient, useEditorDoc } from "../shell/query";
import { Alert } from "../components/ui/Alert";
import { LoadingLine } from "../components/ui/EmptyState";
import { plural } from "../plural";
import { usePageUsable } from "../telemetry/usable";

const HOW_TO =
  "To make a listing template, open a finished listing and choose Create listing template.";

function sourceFrom(params: URLSearchParams): ListingTemplateSource | null {
  const listing = params.get("from_listing");
  if (listing) return { kind: "listing", name: listing };
  const template = params.get("from_template");
  if (template) return { kind: "listing-template", name: template };
  return null;
}

function ownerOf(template: ListingTemplateDetail): MediaOwner | null {
  if (template.name !== "") return { kind: "listing-template", name: template.name };
  if (template.source === null || template.source === undefined) return null;
  return {
    kind: template.source.kind,
    name: template.source.name,
    copies: Object.fromEntries(template.assets.map((asset) => [asset.ref, asset.source_ref])),
  };
}

interface Loaded {
  detail: ListingDetail;
  owner: MediaOwner | null;
  /** How many of the source listing's images have layers, which a template leaves out. */
  layeredImages: number;
}

export function ListingTemplateEditorPage() {
  const { name, section } = useParams<{ name?: string; section?: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const routeName = name ?? null;
  const source = routeName === null ? sourceFrom(params) : null;
  const sourceKey = source === null ? null : `${source.kind}:${source.name}`;
  const key = routeName ?? sourceKey;

  // `/new` to `/:name` remounts, so the editor seeds the new address as `ListingEditorPage` does.
  const read = useEditorDoc(
    ["listing-template-editor", key],
    async (): Promise<Loaded> => {
      const loaded = await (routeName !== null
        ? dataOf(client.GET("/api/listing-templates/{name}", templatePath(routeName)))
        : getListingTemplateDraft(source as ListingTemplateSource));
      return {
        detail: templateAsListing(loaded),
        owner: ownerOf(loaded),
        layeredImages: loaded.layered_images,
      };
    },
    key !== null,
  );
  const initial = read.data ?? null;
  const loadError = read.error === null ? "" : errorMessage(read.error);
  usePageUsable(key === null || initial !== null);

  if (key === null) return <p className="app__status">{HOW_TO}</p>;
  if (loadError) return <p className="app__status">{loadError}</p>;
  if (initial === null) return <LoadingLine />;

  return (
    <ListingTemplateEditor
      name={routeName}
      initial={initial}
      source={source}
      onBack={() => navigate("/listing-templates")}
      onNamed={(next, fresh) => {
        const owner: MediaOwner = { kind: "listing-template", name: next };
        queryClient.setQueryData<Loaded>(["listing-template-editor", next], {
          detail: fresh,
          owner,
          layeredImages: 0,
        });
        const at = section === undefined ? "" : `/${section}`;
        navigate(`/listing-templates/${encodeURIComponent(next)}${at}`, { replace: true });
      }}
    />
  );
}

function ListingTemplateEditor({
  name,
  initial,
  source,
  onBack,
  onNamed,
}: {
  name: string | null;
  initial: Loaded;
  source: ListingTemplateSource | null;
  onBack: () => void;
  onNamed: (name: string, fresh: ListingDetail) => void;
}) {
  const [owner, setOwner] = useState(initial.owner);
  const { detail, update, flush, commitName, save } = useAutosave(name, initial.detail, {
    transport: listingTemplateTransport(source),
    onNamed: (next, fresh) => {
      setOwner({ kind: "listing-template", name: next });
      onNamed(next, fresh);
    },
  });

  const blocker = useUnsavedWarning(save.kind === "unsaved");
  const navigate = useNavigate();
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState("");
  const savedName = detail.name || name;

  function clone(template: string) {
    void flush().then((settled) => {
      if (settled.written) {
        navigate(`/listing-templates/new?from_template=${encodeURIComponent(template)}`);
      }
    });
  }

  function confirmDelete(template: string) {
    setDeleting(false);
    setActionError("");
    client
      .DELETE("/api/listing-templates/{name}", templatePath(template))
      // Replace, not push: Back must not return to a template that is gone,
      // and a replace is not held by the unsaved-edits warning -- the seller
      // has just confirmed they are done with it.
      .then(() => navigate("/listing-templates", { replace: true }))
      .catch(() => setActionError(`Could not delete ${template}`));
  }

  return (
    <>
      <ListingEditorShell
        kind="listing-template"
        detail={detail}
        update={update}
        flush={flush}
        owner={owner}
        head={
          <>
            <EditorHead
              kind="listing-template"
              detail={detail}
              onBack={onBack}
              flush={flush}
              title={
                <EditableName
                  value={name ?? ""}
                  onCommit={commitName}
                  error={
                    save.kind === "name-taken"
                      ? { name: save.name, message: "that name is already taken" }
                      : null
                  }
                  busy={save.kind === "saving"}
                  placeholder="Name this template…"
                  label="Template name"
                />
              }
              meta={<SaveMeta save={save} name={detail.name || name} subject="listing-template" />}
              actions={
                savedName && (
                  <>
                    <ActionLink
                      icon={<CopySimpleIcon aria-hidden="true" />}
                      onClick={() => clone(savedName)}
                    >
                      Clone
                    </ActionLink>
                    <ActionLink
                      tone="danger"
                      icon={<TrashIcon aria-hidden="true" />}
                      onClick={() => setDeleting(true)}
                    >
                      Delete
                    </ActionLink>
                    {actionError && <HeadAlert>{actionError}</HeadAlert>}
                  </>
                )
              }
            />
            {initial.layeredImages > 0 && (
              <Alert tone="warn" className="mb-3">
                The layers on {plural(initial.layeredImages, "image")} won’t be in this template.
                The listing keeps them.
              </Alert>
            )}
          </>
        }
      />
      {deleting && savedName && (
        <ConfirmDialog
          title={templateDeleteTitle(savedName)}
          confirmLabel="Delete"
          danger
          details={TEMPLATE_DELETE_DETAILS}
          onConfirm={() => confirmDelete(savedName)}
          onCancel={() => setDeleting(false)}
        />
      )}
      {blocker !== null && (
        <ConfirmDialog
          title="Leave without saving this listing template?"
          confirmLabel="Leave"
          details="The last complete version stays saved. The changes that made it incomplete are lost."
          onConfirm={blocker.proceed}
          onCancel={blocker.stay}
        />
      )}
    </>
  );
}
