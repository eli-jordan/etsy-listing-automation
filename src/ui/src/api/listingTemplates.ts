import { client, dataOf } from "./client";
import { escapedEachSegment } from "./listings";
import type {
  ListingTemplateDetail,
  ListingTemplateSaveResult,
  ListingTemplateSource,
} from "../types";

export const templatePath = (name: string) => ({ params: { path: { name } } });

function sourceQuery(source: ListingTemplateSource) {
  return source.kind === "listing" ? { from_listing: source.name } : { from_template: source.name };
}

/** A new listing template's draft, copied from its one source. */
export function getListingTemplateDraft(
  source: ListingTemplateSource,
): Promise<ListingTemplateDetail> {
  const params = { query: sourceQuery(source) };
  return dataOf(client.GET("/api/listing-templates/draft", { params }));
}

/** `document`: the seller's edits made before naming it. */
export function createListingTemplate(
  name: string,
  source: ListingTemplateSource,
  document?: Record<string, unknown>,
): Promise<ListingTemplateSaveResult> {
  const body = { name, ...sourceQuery(source), ...(document === undefined ? {} : { document }) };
  return dataOf(client.POST("/api/listing-templates", { body }));
}

export function listingTemplateMediaThumbnailUrl(template: string, path: string): string {
  return `/api/listing-templates/${encodeURIComponent(template)}/media-files/${escapedEachSegment(path)}/thumbnail`;
}

export function listingTemplateMediaFileUrl(template: string, path: string): string {
  return `/api/listing-templates/${encodeURIComponent(template)}/media-files/${escapedEachSegment(path)}/file`;
}
