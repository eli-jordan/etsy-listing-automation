import type { MaskEdit } from "./preparation";
import { api, ApiError, client, dataOf, detailMessage, formBody, withTuples } from "./client";
import type { components } from "./schema";
import type {
  BoundingBox,
  DesignSummary,
  Renderer,
  Placement,
  TemplateConfigState,
  TemplateKind,
} from "../types";

/** A template.yaml save's failure; the save path moves onto `ApiError` with the save engine. */
export class CalibratorApiError extends Error {}

/** `revision` is the bare id preparation reports as `config_revision` and a
 * preview takes as `calibration_revision`, not the quoted ETag; `""` without one. */
export interface TemplateConfigDocument {
  config: TemplateConfigState;
  modifiedAt: string;
  revision: string;
}

export class TemplateConflictError extends CalibratorApiError {
  constructor() {
    super("Template changed elsewhere. Reload before saving.");
  }
}

function revisionOf(response: Response | undefined): string {
  return (response?.headers.get("ETag") ?? "").replace(/^"|"$/g, "");
}

/** `null` before the template has a template.yaml (a 404). */
export async function getTemplateConfig(name: string): Promise<TemplateConfigDocument | null> {
  try {
    const { data, response } = await client.GET("/api/templates/{name}/config", {
      cache: "no-store",
      params: { path: { name } },
    });
    const modifiedAt = response.headers.get("Last-Modified");
    if (data === undefined || modifiedAt === null)
      throw new Error("The template's config came back without its save time.");
    return {
      config: withTuples<TemplateConfigState>(data),
      modifiedAt,
      revision: revisionOf(response),
    };
  } catch (failure) {
    if (failure instanceof ApiError && failure.status === 404) return null;
    throw failure;
  }
}

export interface SavedTemplateConfig {
  config: TemplateConfigState;
  revision: string;
}

export async function saveTemplateConfig(
  name: string,
  config: TemplateConfigState,
  maskEdits: MaskEdit[],
  revision: string,
): Promise<SavedTemplateConfig> {
  const { data, error, response } = await api.PUT("/api/templates/{name}/config", {
    params: { path: { name }, header: { "if-match": revision ? '"' + revision + '"' : "" } },
    body: { request_id: crypto.randomUUID(), config, mask_edits: maskEdits },
  });
  if (error) {
    if (response?.status === 409 || response?.status === 412) throw new TemplateConflictError();
    const fallback = "could not save template.yaml";
    throw new CalibratorApiError(
      response?.status === 422 ? detailMessage(error, fallback) : fallback,
    );
  }
  return { config: withTuples<TemplateConfigState>(data), revision: revisionOf(response) };
}

export type TemplateRenameResult = components["schemas"]["TemplateRenameResponse"];

/** The template's path params, for a direct `client` call. */
export const templatePath = (name: string) => ({ params: { path: { name } } });

export async function assignKind(name: string, kind: TemplateKind): Promise<TemplateConfigState> {
  const data = await dataOf(
    client.POST("/api/templates/{name}/kind", { ...templatePath(name), body: { kind } }),
  );
  return withTuples<TemplateConfigState>(data);
}

export function uploadDesign(file: File): Promise<DesignSummary> {
  const form = new FormData();
  form.append("file", file);
  return dataOf(client.POST("/api/designs", { body: formBody(form) }));
}

/** A plain URL, so the browser caches it and there is no object URL to revoke.
 * Omit `colour` only where the photo stands for the whole template (the
 * calibrator's rail): without it every colour of a set draws the same picture. */
export function templateThumbnailUrl(name: string, colour?: string | null): string {
  const base = `/api/templates/${encodeURIComponent(name)}/thumbnail`;
  return colour ? `${base}?colour=${encodeURIComponent(colour)}` : base;
}

export function templatePhotoUrl(name: string, colour?: string | null): string {
  const base = `/api/templates/${encodeURIComponent(name)}/photo`;
  return colour ? `${base}?colour=${encodeURIComponent(colour)}` : base;
}

export function designThumbnailUrl(id: string): string {
  return `/api/designs/${encodeURIComponent(id)}/thumbnail`;
}

export function templateDesignPreviewUrl(
  name: string,
  design: string | { testDesign: string },
  colour?: string | null,
): string {
  const params = new URLSearchParams(
    typeof design === "string" ? { design } : { test_design: design.testDesign },
  );
  if (colour) params.set("colour", colour);
  return `/api/templates/${encodeURIComponent(name)}/design-preview?${params.toString()}`;
}

export type PositionedListing = components["schemas"]["PositionedListingResponse"];

type PreviewBody = {
  calibration_revision?: string;
  /** The labels `calibration_revision` was saved with. */
  labels?: string[];
  mask_edits?: MaskEdit[];
} & (
  | { colour: string; bounding_box: BoundingBox; renderer: Renderer }
  | { placements: Placement[]; renderer: Renderer }
  | { bounding_box: BoundingBox; renderer: Renderer }
);

export type PreviewScale = "editor" | "full";

/** Returns an object URL the caller must revoke. */
export async function renderPreview(
  name: string,
  body: PreviewBody,
  design: string = "bundled-grid",
  scale: PreviewScale = "full",
): Promise<string> {
  const response = await fetch(
    `/api/templates/${encodeURIComponent(name)}/preview?scale=${scale}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, design }),
    },
  );
  if (!response.ok) throw await ApiError.of(response);
  return URL.createObjectURL(await response.blob());
}
