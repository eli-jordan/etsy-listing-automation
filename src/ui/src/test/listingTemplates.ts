import { type Mock, vi } from "vitest";
import type {
  ListingTemplateDetail,
  ListingTemplateSaveResult,
  ListingTemplateSummary,
  MediaFileSummary,
} from "../types";
import { type FakeApi, fakeApi, refusal } from "./api";

type Answer<T> = Promise<T | Response>;

export interface FakeListingTemplates {
  /** `GET /api/listing-templates`: none unless a test gives some. */
  listListingTemplates: Mock<() => Answer<ListingTemplateSummary[]>>;
  /** `GET /api/listing-templates/{name}`. */
  getListingTemplate: Mock<(name: string) => Answer<ListingTemplateDetail>>;
  /** `PUT /api/listing-templates/{name}`: the whole document. */
  putListingTemplate: Mock<
    (name: string, document: Record<string, unknown>) => Answer<ListingTemplateSaveResult>
  >;
  /** `POST /api/listing-templates/{name}/rename`. */
  renameListingTemplate: Mock<(name: string, newName: string) => Answer<ListingTemplateDetail>>;
  /** `DELETE /api/listing-templates/{name}`: deleted (a 204) unless it answers a refusal. */
  deleteListingTemplate: Mock<(name: string) => Promise<Response | undefined>>;
  /** `GET /api/listing-templates/{template}/media-files`: none unless a test gives some. */
  listListingTemplateMediaFiles: Mock<(name: string) => Answer<MediaFileSummary[]>>;
}

let made: { server: FakeApi; templates: FakeListingTemplates } | null = null;

/**
 * The listing-template routes on the test's fake server, each answered by a handle a test
 * changes or reads; a read of one template is a 404 unless a test gives it. One per test: every
 * call in a test answers with the same handles.
 */
export function fakeListingTemplates(): FakeListingTemplates {
  const server = fakeApi();
  if (made?.server === server) return made.templates;
  const gone = async () => refusal(404, "no listing template");
  const t: FakeListingTemplates = {
    listListingTemplates: vi.fn(async () => []),
    getListingTemplate: vi.fn(gone),
    putListingTemplate: vi.fn(gone),
    renameListingTemplate: vi.fn(gone),
    deleteListingTemplate: vi.fn(async () => undefined),
    listListingTemplateMediaFiles: vi.fn(async () => []),
  };
  const name = (params: Record<string, string | undefined>) => params.name ?? "";
  server
    .on("GET", "/api/listing-templates", () => t.listListingTemplates())
    .on("GET", "/api/listing-templates/{name}", ({ params }) => t.getListingTemplate(name(params)))
    .on("PUT", "/api/listing-templates/{name}", ({ params, body }) =>
      t.putListingTemplate(name(params), body as Record<string, unknown>),
    )
    .on("POST", "/api/listing-templates/{name}/rename", ({ params, body }) =>
      t.renameListingTemplate(name(params), (body as { new_name: string }).new_name),
    )
    .on("DELETE", "/api/listing-templates/{name}", async ({ params }) => {
      return (await t.deleteListingTemplate(name(params))) ?? new Response(null, { status: 204 });
    })
    .on("GET", "/api/listing-templates/{template}/media-files", ({ params }) =>
      t.listListingTemplateMediaFiles(params.template ?? ""),
    );
  made = { server, templates: t };
  return t;
}
