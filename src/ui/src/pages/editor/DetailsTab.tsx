import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { client, dataOf } from "../../api/client";
import { listCommonCopy } from "../../api/listings";
import { etsySectionsQuery } from "../../api/queries";
import { queryClient, useData } from "../../shell/query";
import type { CommonCopySummary, EtsySectionSummary, ListingDetail } from "../../types";
import { AiChoiceDrawer } from "./aiSeo/AiChoiceDrawer";
import { CommonCopyPicker } from "./CommonCopyPicker";
import { MarketListingsPanel } from "./market/MarketListingsPanel";
import { AiSeoControl } from "./aiSeo/AiSeoControl";
import { AiTagsDrawer } from "./aiSeo/AiTagsDrawer";
import { AiSummary } from "./aiSeo/AiSummary";
import { MAX_TAGS } from "./aiSeo/aiSeoTags";
import type { AiSeoMode } from "./aiSeo/useAiSeoMode";
import { arriveAt, viewScope } from "./editorView";
import { useDrawerMotion } from "./useDrawerMotion";
import { FIELD } from "./wayBack";
import { GROWS } from "../../phone/GlassDetail";
import { useIsPhone } from "../../phone/usePhone";
import { ErrorText } from "../../components/ui/ErrorText";
import { Chip } from "../../components/ui/Chip";

const INLINE_BODY = { title: "Write inline body" };

export const MAX_TITLE_LENGTH = 140;
const CREATE_SECTION_VALUE = "create";

/** Where `config/listing_validation.py` files every description issue
 * (`_COPY_WHERE["description"]`); shown together beneath the description fields. */
const DESCRIPTION_ISSUE_WHERE = "Listing Details › Description";

type Props = {
  detail: ListingDetail;
  onUpdate: (patch: Record<string, unknown>) => void;
  onFlush: () => void;
} & (
  | {
      kind?: "listing";
      aiSeo: AiSeoMode;
      /** It opens at what the description is written from. */
      atBody?: boolean;
    }
  | {
      kind: "listing-template";
      aiSeo?: undefined;
      atBody?: undefined;
    }
);

const NO_SECTIONS: EtsySectionSummary[] = [];
const NO_COPY: CommonCopySummary[] = [];

export function DetailsTab(props: Props) {
  const { detail, onUpdate, onFlush, atBody = false } = props;
  const aiSeo = props.kind === "listing-template" ? null : props.aiSeo;
  const phone = useIsPhone();
  const [tagDraft, setTagDraft] = useState("");
  const shop = useData(etsySectionsQuery).data;
  const sections = shop?.sections ?? NO_SECTIONS;
  const sectionsAvailable = shop?.available ?? false;
  const [creatingSection, setCreatingSection] = useState(false);
  const [sectionDraft, setSectionDraft] = useState("");
  const [sectionCreating, setSectionCreating] = useState(false);
  const [sectionCreateError, setSectionCreateError] = useState<string | null>(null);
  const commonCopy =
    useData({ queryKey: ["common-copy"], queryFn: () => listCommonCopy() }).data ?? NO_COPY;
  const [previewOpen, setPreviewOpen] = useState(false);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewButtonRef = useRef<HTMLButtonElement>(null);
  const phase = aiSeo?.phase ?? null;
  const proposal = aiSeo?.proposal ?? null;
  const drawerMotion = useDrawerMotion(phase, proposal !== null);
  const aiModeButtonRef = useRef<HTMLButtonElement>(null);
  const titleDrawerRef = useRef<HTMLDivElement>(null);
  const hadAiSeoProposal = useRef(false);
  const tags = detail.etsy.tags;
  const titleError = detail.field_errors["etsy.title"];
  const sectionError = detail.field_errors["etsy.section"];
  const title = detail.etsy.title;
  const description = detail.etsy.description;
  const descriptionIssues = detail.issues.filter((i) => i.where === DESCRIPTION_ISSUE_WHERE);

  const bodyRef = useRef<HTMLDivElement>(null);
  const scope = viewScope(props.kind ?? "listing", detail.name);
  useLayoutEffect(() => {
    // On a phone the section's own screen does it.
    if (atBody && !phone && bodyRef.current) arriveAt(scope, bodyRef.current);
  }, [atBody, phone, scope]);

  useEffect(() => {
    if (!previewOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!previewRef.current?.contains(event.target as Node)) setPreviewOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreviewOpen(false);
        previewButtonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [previewOpen]);

  useEffect(() => {
    const hasProposal = proposal !== null;
    if (hasProposal && !hadAiSeoProposal.current) {
      titleDrawerRef.current?.querySelector<HTMLButtonElement>(".seo-choice-list button")?.focus();
    } else if (!hasProposal && hadAiSeoProposal.current) {
      aiModeButtonRef.current?.focus();
    }
    hadAiSeoProposal.current = hasProposal;
  }, [proposal]);

  function setBodySource(source: string | null) {
    if (source === null) {
      onUpdate({
        etsy: { description: { ...description, text: description.text ?? "", ref: null } },
      });
      return;
    }
    onUpdate({ etsy: { description: { ...description, text: null, ref: source } } });
  }

  /** The tags field's one way in: typed tags, and a related listing's (plan P10). */
  function addTags(added: string[]) {
    const additions = added.map((t) => t.trim()).filter((t) => t !== "" && !tags.includes(t));
    if (additions.length > 0) {
      onUpdate({ etsy: { tags: [...tags, ...additions] } });
    }
  }

  function commitTags() {
    addTags(tagDraft.split(","));
    setTagDraft("");
  }

  function removeTag(tag: string) {
    onUpdate({ etsy: { tags: tags.filter((t) => t !== tag) } });
  }

  async function commitSection() {
    const title = sectionDraft.trim();
    if (title === "") return;
    setSectionCreating(true);
    setSectionCreateError(null);
    try {
      const created = await dataOf(client.POST("/api/etsy/sections", { body: { title } }));
      queryClient.setQueryData(etsySectionsQuery.queryKey, (current) =>
        current ? { ...current, sections: [...current.sections, created] } : current,
      );
      setCreatingSection(false);
      setSectionDraft("");
      onUpdate({ etsy: { section: created.title } });
      onFlush();
    } catch {
      setSectionCreateError("Could not create the section on Etsy. Check your Etsy sign-in.");
    } finally {
      setSectionCreating(false);
    }
  }

  const fields = (
    <div className="details-tab phone:[&_.field]:scroll-mt-(--editor-under-pins) phone:[&_.field:has(>.field\_\_line)]:relative phone:[&_.field\_\_line]:block phone:[&_.field\_\_count]:absolute phone:[&_.field\_\_count]:top-0 phone:[&_.field\_\_count]:right-0 phone:[&_.field\_\_count]:mt-0 phone:[&_.field\_\_count]:text-sm">
      {/* A phone draws no box round the fields: the brief has its own card, the AI summary
          is its own block, and the fields follow on the page. */}
      <fieldset className="seo-details-fieldset phone:[border:none] phone:[background:transparent] phone:p-0">
        <legend className="absolute size-[1px] overflow-hidden [clip-path:inset(50%)] whitespace-nowrap">
          Listing details
        </legend>

        {aiSeo !== null && (
          <>
            <div className="seo-brief-row phone:mt-0 phone:grid-cols-[minmax(0,1fr)] phone:gap-y-2 phone:rounded-lg phone:border phone:border-divider phone:p-3 phone:[background:var(--color-surface)] phone:[&>.seo-ai-mode-progress]:row-[4]">
              <div className="field">
                <label htmlFor="details-brief">Brief</label>
                <textarea
                  id="details-brief"
                  className={GROWS}
                  placeholder="Describe the design and include any exact words shown in it."
                  value={detail.brief}
                  onChange={(event) => onUpdate({ brief: event.target.value })}
                  onBlur={onFlush}
                />
              </div>
              <AiSeoControl mode={aiSeo} buttonRef={aiModeButtonRef} />
            </div>

            {phone && aiSeo.proposal !== null && (
              <AiSummary proposal={aiSeo.proposal} tags={tags} market={aiSeo.market} />
            )}

            <div className={titleError ? "field field--invalid" : "field"}>
              <label htmlFor="details-title">Title</label>
              <div className="field__line">
                <div className="field__stack">
                  <TitleField
                    phone={phone}
                    title={title}
                    onChange={(value) => onUpdate({ etsy: { title: value } })}
                    onFlush={onFlush}
                  />
                  {titleError && (
                    <ErrorText inline className="block mt-[3px]">
                      {titleError}
                    </ErrorText>
                  )}
                  {aiSeo.proposal?.resolution.title === "pending" && (
                    <div ref={titleDrawerRef}>
                      <AiChoiceDrawer
                        enter={drawerMotion}
                        field="title"
                        options={aiSeo.proposal.proposal.titles}
                        staleReason={aiSeo.staleReason}
                        rationale={aiSeo.proposal.proposal.rationale}
                        warnings={aiSeo.proposal.proposal.warnings}
                        observedText={aiSeo.proposal.proposal.observed_text}
                        onChoose={aiSeo.chooseTitle}
                        onReject={aiSeo.rejectTitle}
                      />
                    </div>
                  )}
                </div>
                <span className="field__count">
                  {title.length} / {MAX_TITLE_LENGTH}
                </span>
              </div>
            </div>

            <div className="field">
              <label htmlFor="details-tag-draft">Tags</label>
              <div className="chips">
                {tags.map((tag) => (
                  <Chip key={tag} onRemove={() => removeTag(tag)} removeLabel={`Remove ${tag}`}>
                    {tag}
                  </Chip>
                ))}
                {tags.length === 0 && (
                  <span className="text-xs italic text-ink-faint">No tags yet</span>
                )}
              </div>
              <div className="field__line">
                <div className="field__stack">
                  <input
                    id="details-tag-draft"
                    className="input mt-[6px] [.field\_\_line_&]:mt-0"
                    type="text"
                    placeholder={
                      phone
                        ? "Add tags, comma separated"
                        : "Type or paste tags, comma separated — press Enter to add"
                    }
                    value={tagDraft}
                    onChange={(event) => setTagDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        commitTags();
                      }
                    }}
                    onBlur={commitTags}
                  />
                  {aiSeo.proposal?.resolution.tags === "pending" && (
                    <AiTagsDrawer
                      enter={drawerMotion}
                      tags={aiSeo.proposal.proposal.tags}
                      selected={tags}
                      staleReason={aiSeo.staleReason}
                      rationale={aiSeo.proposal.proposal.rationale}
                      warnings={aiSeo.proposal.proposal.warnings}
                      observedText={aiSeo.proposal.proposal.observed_text}
                      onToggle={aiSeo.toggleTag}
                      onAcceptBest={aiSeo.acceptBestTags}
                      onClose={aiSeo.closeTags}
                    />
                  )}
                </div>
                <span className="field__count">
                  {tags.length} / {MAX_TAGS}
                </span>
              </div>
            </div>

            <div className="field">
              <label htmlFor="details-description-lead">Description Lead</label>
              <textarea
                id="details-description-lead"
                className={GROWS}
                value={description.lead}
                onChange={(event) =>
                  onUpdate({
                    etsy: { description: { ...description, lead: event.target.value } },
                  })
                }
                onBlur={onFlush}
              />
              {aiSeo.proposal?.resolution.lead === "pending" && (
                <AiChoiceDrawer
                  enter={drawerMotion}
                  field="description_lead"
                  options={aiSeo.proposal.proposal.description_leads}
                  staleReason={aiSeo.staleReason}
                  rationale={aiSeo.proposal.proposal.rationale}
                  warnings={aiSeo.proposal.proposal.warnings}
                  observedText={aiSeo.proposal.proposal.observed_text}
                  onChoose={aiSeo.chooseLead}
                  onReject={aiSeo.rejectLead}
                />
              )}
            </div>
          </>
        )}

        <div
          ref={bodyRef}
          className={descriptionIssues.length > 0 ? "field field--invalid" : "field"}
        >
          <label htmlFor={FIELD.description}>Description Body</label>
          <CommonCopyPicker
            id={FIELD.description}
            value={description.ref ?? null}
            items={commonCopy}
            own={INLINE_BODY}
            searchLabel="Search description body sources"
            listLabel="Description body sources"
            onSelect={(source) => {
              setBodySource(source);
              onFlush();
            }}
          />

          {description.ref === null && (
            <textarea
              id="details-description-text"
              aria-label="Description body"
              value={description.text ?? ""}
              onChange={(event) =>
                onUpdate({
                  etsy: { description: { ...description, text: event.target.value, ref: null } },
                })
              }
              onBlur={onFlush}
            />
          )}

          {descriptionIssues.map((issue, index) => (
            <ErrorText key={index} inline className="block mt-[3px]">
              {issue.message}
            </ErrorText>
          ))}
          {aiSeo === null && (
            <span className="hint block mt-[3px]">
              Each listing's own description lead is placed above this body.
            </span>
          )}
        </div>

        <div className="relative my-3 mx-0" ref={previewRef}>
          <button
            ref={previewButtonRef}
            type="button"
            className="btn-link text-md phone:min-h-[44px]"
            aria-expanded={previewOpen}
            aria-controls="details-description-preview"
            onClick={() => setPreviewOpen((open) => !open)}
          >
            Description preview
          </button>
          {previewOpen && (
            <div
              id="details-description-preview"
              className="description-preview-card"
              role="region"
              aria-label="Description preview"
            >
              <strong className="description-preview-card__title">Description preview</strong>
              <p className="description-preview">{detail.description_composed}</p>
            </div>
          )}
        </div>

        <div className={sectionError ? "field field--invalid" : "field"}>
          <label htmlFor="details-section">Section</label>
          {sectionsAvailable ? (
            <select
              id="details-section"
              className="input"
              value={
                creatingSection
                  ? CREATE_SECTION_VALUE
                  : String(
                      sections.find((section) => section.title === detail.etsy.section)?.id ?? "",
                    )
              }
              onChange={(event) => {
                if (event.target.value === CREATE_SECTION_VALUE) {
                  setCreatingSection(true);
                  setSectionCreateError(null);
                  return;
                }
                setCreatingSection(false);
                const selected = sections.find(
                  (section) => String(section.id) === event.target.value,
                );
                onUpdate({ etsy: { section: selected?.title ?? null } });
                onFlush();
              }}
            >
              <option value="">No section</option>
              {sections.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.title}
                </option>
              ))}
              <option value={CREATE_SECTION_VALUE}>Create new section…</option>
            </select>
          ) : (
            <input
              id="details-section"
              className="input"
              type="text"
              value={detail.etsy.section ?? ""}
              onChange={(event) => onUpdate({ etsy: { section: event.target.value || null } })}
              onBlur={onFlush}
            />
          )}
          {creatingSection && (
            <form
              className="section-create"
              onSubmit={(event) => {
                event.preventDefault();
                void commitSection();
              }}
            >
              <label htmlFor="details-new-section">New section name</label>
              <input
                id="details-new-section"
                className="input"
                type="text"
                autoFocus
                value={sectionDraft}
                onChange={(event) => setSectionDraft(event.target.value)}
              />
              <button
                className="btn btn-primary"
                type="submit"
                disabled={sectionCreating || sectionDraft.trim() === ""}
              >
                {sectionCreating ? "Creating…" : "Create section"}
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={sectionCreating}
                onClick={() => {
                  setCreatingSection(false);
                  setSectionDraft("");
                  setSectionCreateError(null);
                }}
              >
                Cancel
              </button>
              {sectionCreateError && (
                <ErrorText inline className="block mt-[3px]">
                  {sectionCreateError}
                </ErrorText>
              )}
            </form>
          )}
          {sectionError && (
            <ErrorText inline className="block mt-[3px]">
              {sectionError}
            </ErrorText>
          )}
        </div>
      </fieldset>
    </div>
  );

  return (
    <div className={aiSeo === null || aiSeo.market === null ? undefined : "mkt-layout"}>
      {fields}
      {aiSeo !== null && aiSeo.market !== null && (
        <MarketListingsPanel
          state={aiSeo.market}
          proposal={aiSeo.proposal?.proposal ?? null}
          tags={{ current: tags, add: (tag) => addTags([tag]) }}
        />
      )}
    </div>
  );
}

/** The title: one line on a desktop; on a phone a field that wraps to show all of it, which still
 * takes one line of text. */
function TitleField({
  phone,
  title,
  onChange,
  onFlush,
}: {
  phone: boolean;
  title: string;
  onChange: (title: string) => void;
  onFlush: () => void;
}) {
  const shared = {
    id: "details-title",
    placeholder: "The title shoppers see on Etsy",
    value: title,
    onBlur: onFlush,
  };
  if (!phone) {
    return (
      <input
        {...shared}
        className="input"
        type="text"
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <textarea
      {...shared}
      rows={1}
      className="min-h-0 resize-none [field-sizing:content]"
      onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.preventDefault();
      }}
    />
  );
}
