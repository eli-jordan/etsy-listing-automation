import { ApiError } from "../api/client";
import { errorMessage } from "../errors";
import type { Issue, ListingDetail } from "../types";
import { type Clock, type Settled, WRITTEN, WriteLoop } from "./writeLoop";
import { Listeners } from "./listeners";

export type Patch = Record<string, unknown>;

export type ListingSave =
  | { kind: "unnamed" }
  | { kind: "saving" }
  | { kind: "saved"; savedAt: number }
  | { kind: "unsaved"; reason?: string }
  | { kind: "name-taken"; name: string }
  | { kind: "save-failed" };

export type SaveOutcome =
  | { saved: true; detail: ListingDetail }
  | { saved: false; issues: Issue[] | null; field_errors: Record<string, string> };

export interface AutosaveTransport {
  /** The stored document, out of what the editor shows. */
  document: (detail: ListingDetail) => Patch;
  describe: ((candidate: Patch) => Promise<ListingDetail>) | null;
  create: (name: string, candidate: Patch) => Promise<SaveOutcome>;
  /** `patch`: the edits since the last save; `candidate`: the whole document with them;
   * `gallery`: the `media_version` the page's gallery came from. A `412` refuses a patch whose
   * `media` was made from an older one. */
  save: (name: string, patch: Patch, candidate: Patch, gallery: string) => Promise<SaveOutcome>;
  read: (name: string) => Promise<ListingDetail>;
  rename: (from: string, to: string) => Promise<ListingDetail>;
}

export interface AutosaveView {
  detail: ListingDetail;
  save: ListingSave;
  /** Why the page's gallery is no longer saved: it changed elsewhere (`loadGallery`). */
  galleryConflict: string | null;
}

const GALLERY_CONFLICT =
  "This listing’s images changed somewhere else, so your change to them wasn’t saved. Load the saved images, then make it again. Everything else you type is still saved.";

const SAVING: ListingSave = { kind: "saving" };

const NOT_ON_DISK: Settled = { written: false, message: "This listing has no name yet" };

function saved(savedAt = Date.now()): ListingSave {
  return { kind: "saved", savedAt };
}

function initialSave(name: string | null, modifiedAt: string | null): ListingSave {
  if (name === null) return { kind: "unnamed" };
  return saved(modifiedAt === null ? Date.now() : Date.parse(modifiedAt));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergePatch(base: Patch, patch: Patch): Patch {
  const merged: Patch = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (key === "etsy" && isPlainObject(value) && isPlainObject(merged.etsy)) {
      merged.etsy = { ...merged.etsy, ...value };
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

/** The field error no single field owns. */
export const ROOT_FIELD_ERROR = "__root__";

function withoutGallery(patch: Patch): Patch {
  return Object.fromEntries(Object.entries(patch).filter(([key]) => key !== "media"));
}

const CREATE_ONLY: Patch = {};

function refusalMessage(fieldErrors: Record<string, string>): string {
  return (
    fieldErrors[ROOT_FIELD_ERROR] ??
    Object.values(fieldErrors)[0] ??
    "The server would not write this document"
  );
}

export class ListingAutosave {
  private view: AutosaveView;
  private readonly listeners = new Listeners();
  private name: string | null;
  private draftName = "";
  private naming = false;
  private adoptedSinceLastSend: Patch | null = null;
  private onNamed: ((name: string, fresh: ListingDetail) => void) | undefined = undefined;
  private readonly transport: AutosaveTransport;
  private readonly loop: WriteLoop<Patch>;

  constructor(
    name: string | null,
    initial: ListingDetail,
    transport: AutosaveTransport,
    clock?: Clock,
  ) {
    this.name = name;
    this.transport = transport;
    this.view = {
      detail: initial,
      save: initialSave(name, initial.modified_at),
      galleryConflict: null,
    };
    this.loop = new WriteLoop<Patch>({
      send: (patch) => this.send(patch),
      merge: mergePatch,
      failed: (error) => this.failed(error),
      ...(clock === undefined ? {} : { clock }),
    });
  }

  subscribe = this.listeners.subscribe;

  snapshot = () => this.view;

  connect(onNamed: ((name: string, fresh: ListingDetail) => void) | undefined) {
    this.onNamed = onNamed;
  }

  update = (patch: Patch) => {
    this.show({ detail: this.merged(patch) });
    this.loop.edit(patch);
  };

  adopt = (patch: Patch) => {
    this.adoptedSinceLastSend = mergePatch(this.adoptedSinceLastSend ?? {}, patch);
    this.show({ detail: this.merged(patch) });
  };

  /** Shows the listing as the server has it once every edit so far is saved; an edit made while
   * it reads stays. */
  refresh = () =>
    this.loop.afterWrite(async () => {
      if (this.name === null) return;
      const adoptedWhenSent = this.adoptedSinceLastSend;
      const fresh = await this.transport.read(this.name).catch(() => null);
      if (fresh) this.show({ detail: this.answered(fresh, { adoptedWhenSent }) });
    });

  /** Ends a gallery conflict: the saved images replace the page's. */
  loadGallery = async () => {
    if (this.name === null) return;
    try {
      const { media, media_version, picture_versions } = await this.transport.read(this.name);
      this.adopt({ media, media_version, picture_versions });
      this.show({ galleryConflict: null });
    } catch (error) {
      const galleryConflict = `${GALLERY_CONFLICT}\nCouldn’t load them: ${errorMessage(error)}`;
      this.show({ galleryConflict });
    }
  };

  flush = async (): Promise<Settled> => {
    const settled = await this.loop.flush();
    if (!settled.written) return settled;
    if (this.view.galleryConflict !== null)
      return { written: false, message: this.view.galleryConflict };
    return this.name === null ? NOT_ON_DISK : settled;
  };

  commitName = (next: string) => {
    if (next === this.name || this.naming) return;
    this.naming = true;
    this.show({ save: SAVING });
    const named = this.name === null ? this.create(next) : this.moveTo(next);
    void named.then(() => {
      this.naming = false;
    });
  };

  private create(next: string): Promise<Settled> {
    this.draftName = next;
    this.loop.edit(CREATE_ONLY);
    return this.loop.flush();
  }

  private moveTo(next: string): Promise<Settled> {
    return this.loop.afterWrite(async () => {
      const from = this.name;
      if (from === null) return;
      const adoptedWhenSent = this.adoptedSinceLastSend;
      try {
        const fresh = await this.transport.rename(from, next);
        this.name = next;
        this.landed(fresh, adoptedWhenSent);
        this.onNamed?.(next, fresh);
      } catch {
        this.show({ save: { kind: "name-taken", name: next } });
      }
    });
  }

  private send(patch: Patch): Promise<Settled> {
    if (this.name !== null) return this.save(this.name, patch);
    if (this.draftName !== "") return this.createNamed(this.draftName, patch);
    return this.describe(patch);
  }

  private async save(name: string, edits: Patch): Promise<Settled> {
    const patch = this.view.galleryConflict === null ? edits : withoutGallery(edits);
    if (Object.keys(patch).length === 0) return WRITTEN;
    const { save: before, detail } = this.view;
    this.show({ save: SAVING });
    const adoptedWhenSent = this.adoptedSinceLastSend;
    const candidate = this.candidate(patch);
    let outcome: SaveOutcome;
    try {
      outcome = await this.transport.save(name, patch, candidate, detail.media_version);
    } catch (error) {
      if (!("media" in patch) || !(error instanceof ApiError) || error.status !== 412) throw error;
      this.show({ save: before, galleryConflict: GALLERY_CONFLICT });
      return this.save(name, patch);
    }
    if (!outcome.saved) return this.refused(outcome);
    this.landed(outcome.detail, adoptedWhenSent, "media" in patch);
    return WRITTEN;
  }

  private async createNamed(next: string, patch: Patch): Promise<Settled> {
    this.show({ save: SAVING });
    const adoptedWhenSent = this.adoptedSinceLastSend;
    const outcome = await this.transport.create(next, this.candidate(patch));
    if (!outcome.saved) return this.refused(outcome);
    this.name = next;
    this.landed(outcome.detail, adoptedWhenSent, true);
    this.onNamed?.(next, outcome.detail);
    return WRITTEN;
  }

  private async describe(patch: Patch): Promise<Settled> {
    if (this.transport.describe === null) return NOT_ON_DISK;
    const adoptedWhenSent = this.adoptedSinceLastSend;
    const fresh = await this.transport.describe(this.candidate(patch));
    this.show({ detail: this.answered(fresh, { adoptedWhenSent, unwritten: patch }) });
    return NOT_ON_DISK;
  }

  private candidate(patch: Patch): Patch {
    return mergePatch(this.transport.document(this.view.detail), patch);
  }

  private landed(fresh: ListingDetail, adoptedWhenSent: Patch | null, gallerySent = false) {
    const detail = this.answered(fresh, { adoptedWhenSent, gallerySent });
    this.show(this.loop.held === null ? { detail, save: saved() } : { detail });
  }

  private answered(
    fresh: ListingDetail,
    {
      adoptedWhenSent,
      unwritten = {},
      gallerySent = false,
    }: { adoptedWhenSent: Patch | null; unwritten?: Patch; gallerySent?: boolean },
  ): ListingDetail {
    if (Object.keys(fresh.field_errors ?? {}).length > 0) {
      return { ...this.view.detail, field_errors: fresh.field_errors };
    }
    if (this.adoptedSinceLastSend === adoptedWhenSent) this.adoptedSinceLastSend = null;
    const overlay = mergePatch(
      mergePatch(this.adoptedSinceLastSend ?? {}, unwritten),
      this.loop.held ?? {},
    );
    // An unsaved gallery still comes from the version the page had, unless that was just saved.
    const { media, media_version } = this.view.detail;
    if (this.view.galleryConflict !== null) Object.assign(overlay, { media, media_version });
    else if ("media" in overlay && !gallerySent) Object.assign(overlay, { media_version });
    if (Object.keys(overlay).length === 0) return fresh;
    return mergePatch(fresh, overlay) as ListingDetail;
  }

  private refused(outcome: SaveOutcome & { saved: false }): Settled {
    const reason = outcome.field_errors[ROOT_FIELD_ERROR];
    this.show({
      detail: {
        ...this.view.detail,
        field_errors: outcome.field_errors,
        ...(outcome.issues === null ? {} : { issues: outcome.issues }),
      },
      save: reason === undefined ? { kind: "unsaved" } : { kind: "unsaved", reason },
    });
    return { written: false, message: refusalMessage(outcome.field_errors) };
  }

  private failed(error: unknown): string {
    if (this.name !== null) this.show({ save: { kind: "save-failed" } });
    else if (this.draftName !== "") {
      this.show({ save: { kind: "name-taken", name: this.draftName } });
    }
    return error instanceof Error ? error.message : "Save failed";
  }

  private merged(patch: Patch): ListingDetail {
    return mergePatch(this.view.detail, patch) as ListingDetail;
  }

  private show(next: Partial<AutosaveView>) {
    this.view = { ...this.view, ...next };
    this.listeners.notify();
  }
}
