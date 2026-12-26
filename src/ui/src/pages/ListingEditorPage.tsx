import {
  type ComponentProps,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getListing, getListingDraft } from "../api/listings";
import type { Sample } from "../api/samples";
import { useAssetVersion } from "../layers/editor/assetVersion";
import { queryClient, useEditorDoc } from "../shell/query";
import { EditableName } from "../components/EditableName";
import { StatusTag } from "../components/StatusTag";
import { type LeavingPage, LeavingPageContext } from "../hooks/leavingPage";
import { type UseAutosave, useAutosave } from "../hooks/useAutosave";
import { useIsPhone } from "../phone/usePhone";
import type { Settled } from "../hooks/writeLoop";
import { type MediaOwner, refName } from "../media";
import type { DesignMap, ListingDetail } from "../types";
import type { AiSeoMode } from "./editor/aiSeo/useAiSeoMode";
import { AiWorkflowIndicator } from "./editor/aiSeo/AiWorkflowIndicator";
import { useAiSeoMode } from "./editor/aiSeo/useAiSeoMode";
import { DeployControl } from "./editor/DeployControl";
import { ArtworkStrip } from "./editor/ArtworkStrip";
import { representative, type SlotTarget, type Tone } from "./editor/artwork";
import { DesignSelect } from "./editor/DesignSelect";
import { DEFAULT_PREVIEW, type PreviewDesign, previewArtwork } from "./editor/previewDesign";
import { BuyerMessagesTab } from "./editor/buyerMessages/BuyerMessagesTab";
import { CustomisationTab } from "./editor/CustomisationTab";
import { CustomSummary, DesignSource } from "./editor/DesignSource";
import { type PerOrder, usePerOrder } from "./editor/usePerOrder";
import { SamplesPanel } from "./editor/customisation/SamplesPanel";
import { DetailsTab } from "./editor/DetailsTab";
import { PricingTab } from "./editor/PricingTab";
import { IssuesBanner } from "./editor/IssuesBanner";
import { withoutPosition } from "./editor/positions/document";
import { ListingActions, ReviewButton } from "./editor/ListingActions";
import { HeadAlertSlot } from "./editor/headAlertSlot";
import { type Crumb, PageHead } from "../components/ui/PageHead";
import { ImagesTab } from "./editor/ImagesTab";
import { GalleryConflict } from "./editor/GalleryConflict";
import { imageEditor, phoneLayers, ReviewLeaving } from "./editor/lazyEditors";
import { useImageEditorRoute } from "./editor/useImageEditorRoute";
import { SaveMeta } from "./editor/saveMeta";
import { listingBatchQuery, useListingBatch } from "./editor/useListingBatch";
import { designLibraryQuery, garmentProfilesQuery, templatesQuery } from "../api/queries";
import type { ListingBatch } from "../api/batches";
import { VariantsTab } from "./editor/VariantsTab";
import {
  FIELD,
  isOverReview,
  keptSearch,
  reviewPlace,
  type ReviewPlace,
  reviewUrl,
} from "./editor/wayBack";
import {
  isNullableString,
  useViewScroll,
  useViewState,
  type ViewScope,
  viewScope,
} from "./editor/editorView";
import { LoadingLine } from "../components/ui/EmptyState";
import { Tabs } from "../components/ui/Tabs";
import { usePageUsable } from "../telemetry/usable";
import { useGallery } from "./editor/gallery";
import { PinnedActions } from "./editor/phone/PinnedActions";
import { StartBatchPin } from "./editor/phone/StartBatchPin";
import {
  designPictures,
  isTab,
  SECTION_LABEL,
  type SectionId,
  sectionIssues,
  type Tab,
  tabLabel,
  tabsFor,
} from "./editor/phone/sections";
import {
  PhoneAddressProvider,
  shownSection,
  usePhoneEditorAddress,
  usePhoneSection,
} from "./editor/phone/phoneAddress";
import { SectionScreen, SectionsPage } from "./editor/phone/SectionsPage";
import { waitUntilQuiet } from "../telemetry/waits";

/** The remembered tab, or Variants when this listing has no such tab. */
function useShownTab(scope: ViewScope, tabs: readonly Tab[]): [Tab, (next: Tab) => void] {
  const [remembered, setTab] = useViewState<Tab>(scope, "tab", "variants", isTab);
  return [tabs.includes(remembered) ? remembered : "variants", setTab];
}

const listingKey = (name: string | null, kind: string) =>
  name === null ? ["listing-draft", kind] : ["listing-editor", name];

function forRoute(doc: ListingDetail | null, routeName: string | null): ListingDetail | null {
  return doc !== null && (doc.name || null) === routeName ? doc : null;
}

/** Starts loading an image's editor alongside the listing when the address opens on the image, so
 * that no round trip is added for it. */
function useImageEditorBeside(entryId: string | undefined) {
  const editor = useIsPhone() ? phoneLayers : imageEditor;
  useEffect(() => {
    if (entryId !== undefined) editor.ahead();
  }, [entryId, editor]);
}

/** Starts the reads the editor's tabs make alongside the listing's own, rather than once it
 * has loaded and the tabs mount. Not while the image editor is open over the page: there they
 * would only compete with its own reads. */
function useEditorReadsBeside(name: string | null, tabsShown: boolean) {
  useEffect(() => {
    if (!tabsShown) return;
    void queryClient.prefetchQuery(templatesQuery);
    void queryClient.prefetchQuery(garmentProfilesQuery);
    void queryClient.prefetchQuery(designLibraryQuery);
  }, [tabsShown]);
  useEffect(() => {
    if (tabsShown && name !== null) void queryClient.prefetchQuery(listingBatchQuery(name));
  }, [name, tabsShown]);
}

export function ListingEditorPage() {
  const { name, entryId, section } = useParams<{
    name?: string;
    entryId?: string;
    section?: string;
  }>();
  const navigate = useNavigate();
  const { search } = useLocation();
  const routeName = name ?? null;
  // `?kind=custom` opens the draft with `kind: custom`; the design switch does the same.
  const draftKind = useSearchParams()[0].get("kind") === "custom" ? "custom" : "stock";

  // Naming crosses from `/listings/new` to `/listings/:name`, a route React Router remounts
  // across, so the editor seeds the new address with the document it just saved.
  const read = useEditorDoc(listingKey(routeName, draftKind), () =>
    routeName === null ? getListingDraft(draftKind) : getListing(routeName),
  );
  const initial = forRoute(read.data ?? null, routeName);
  useEditorReadsBeside(routeName, entryId === undefined);
  useImageEditorBeside(entryId);
  // The image editor opens over this page at an address of its own.
  usePageUsable(initial !== null && entryId === undefined);
  const failure =
    routeName === null ? "could not start a new listing" : `failed to load listing ${routeName}`;
  // A failure stays up until another listing has loaded.
  const [loadError, setLoadError] = useState("");
  const kept = initial === null ? loadError : "";
  const shown = read.error === null ? kept : failure;
  if (shown !== loadError) setLoadError(shown);

  if (loadError) return <p className="app__status">{loadError}</p>;
  if (initial === null) return <LoadingLine />;

  return (
    <ListingEditorPageContent
      name={routeName}
      initial={initial}
      onBack={() => navigate("/listings")}
      onNamed={(next, fresh) => {
        queryClient.setQueryData(listingKey(next, draftKind), fresh);
        const at = section === undefined ? "" : `/${section}`;
        navigate(`/listings/${encodeURIComponent(next)}${at}${keptSearch(search)}`, {
          replace: true,
        });
      }}
    />
  );
}

function ListingEditorPageContent({
  name,
  initial,
  onBack,
  onNamed,
}: {
  name: string | null;
  initial: ListingDetail;
  onBack: () => void;
  onNamed: (name: string, fresh: ListingDetail) => void;
}) {
  const autosave = useAutosave(name, initial, { onNamed });
  const { detail, update, adopt, flush, commitName, save } = autosave;
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const fromBatch = useSearchParams()[0].get("batch");
  const fromReview = reviewPlace(search);
  const [leaving, setLeaving] = useState<LeavingPage | null>(null);
  const [member, setMember] = useListingBatch(detail.name);
  const [nameFromDesign, setNameFromDesign] = useState("");
  const [uncommittedName, setUncommittedName] = useState("");
  const aiSeo = useAiSeoMode(detail, update, flush, save, adopt);
  const phone = useIsPhone();

  function changeDesign(next: DesignMap) {
    update({ design: next });
    const chosen = representative(next);
    if (chosen === null || chosen === representative(detail.design)) return;
    if (detail.name === "" && uncommittedName.trim() === "") {
      const named = refName(chosen);
      setNameFromDesign(named);
      commitName(named);
    }
    aiSeo.run.arm();
  }

  // An edit that cannot be written keeps the seller here, the one place it
  // still exists, where the page head says why.
  function navigateOnceWritten(url: string) {
    void flush().then((settled) => {
      if (settled.written) navigate(url);
    });
  }

  return (
    <LeavingPageContext value={leaving}>
      <ListingEditorShell
        detail={detail}
        update={update}
        flush={flush}
        autosave={autosave}
        onDesignChange={changeDesign}
        aiSeo={aiSeo}
        head={
          <EditorHead
            detail={detail}
            onBack={onBack}
            flush={flush}
            back={
              phone && isOverReview(state)
                ? { ...TO_REVIEW, onClick: () => navigate(-1) }
                : wayBack(fromReview, fromBatch, member, (batch) =>
                    navigateOnceWritten(`/batches/${encodeURIComponent(batch)}`),
                  )
            }
            actions={
              detail.name !== "" && (
                <ListingActions
                  detail={detail}
                  member={member}
                  setMember={setMember}
                  update={update}
                  adopt={adopt}
                  flush={flush}
                  onCreateTemplate={() =>
                    navigateOnceWritten(newTemplateFromListingUrl(detail.name))
                  }
                  onDeleted={() => navigate(afterDelete(fromReview, fromBatch), { replace: true })}
                />
              )
            }
            phoneReview={
              phone &&
              member !== null &&
              detail.name !== "" && <ReviewButton member={member} setMember={setMember} />
            }
            activity={<AiWorkflowIndicator steps={aiSeo.run.steps} running={aiSeo.run.busy} />}
            title={
              <EditableName
                value={name ?? nameFromDesign}
                onCommit={commitName}
                onDraftChange={setUncommittedName}
                error={
                  save.kind === "name-taken"
                    ? { name: save.name, message: "that name is already taken" }
                    : null
                }
                busy={save.kind === "saving"}
              />
            }
            meta={<SaveMeta save={save} name={name} phone={phone} />}
          />
        }
      />
      {fromReview && (
        <Suspense>
          <ReviewLeaving place={fromReview} autosave={autosave} onPage={setLeaving} />
        </Suspense>
      )}
    </LeavingPageContext>
  );
}

const TO_REVIEW = { label: "Back to review", title: "Back to review" };

function afterDelete(fromReview: ReviewPlace | null, fromBatch: string | null): string {
  if (fromReview !== null) return reviewUrl(fromReview.batch);
  return fromBatch === null ? "/listings" : `/batches/${encodeURIComponent(fromBatch)}`;
}

/** The editor's way back to where it was opened from; `null` for the list of listings. */
function wayBack(
  fromReview: ReviewPlace | null,
  fromBatch: string | null,
  member: ListingBatch | null,
  onBatch: (batch: string) => void,
): Crumb | null {
  // `ReviewLeaving` has it save first.
  if (fromReview !== null) return { ...TO_REVIEW, to: fromReview.to };
  return fromBatch === null ? null : backToBatch(fromBatch, member, onBatch);
}

/** The editor's way back when it was opened from a batch: to that batch, saving first. */
function backToBatch(
  batch: string,
  member: ListingBatch | null,
  onBack: (batch: string) => void,
): Crumb {
  const label = member !== null && member.batch_id === batch ? ` ${member.label}` : "";
  return { label: "Back to batch", title: `Back to batch${label}`, onClick: () => onBack(batch) };
}

function newTemplateFromListingUrl(listing: string): string {
  return `/listing-templates/new?from_listing=${encodeURIComponent(listing)}`;
}

/** The head's wrapper: a phone's section screen (`editor-head--section`), whose bar names the
 * section, leaves the head only the save state and the AI steps, on a compact line with no rule
 * so the section starts right under the bar; a desktop with inline actions moves the rule. */
function headWrapper(section: SectionId | null, inlineActions: ReactNode): string | undefined {
  if (section !== null) return "editor-head--section";
  return inlineActions ? "editor-head--actions" : undefined;
}

function headCrumb({
  section,
  listing,
  back,
  onBack,
  close,
}: {
  section: SectionId | null;
  listing: boolean;
  back: Crumb | null;
  onBack: () => void;
  close: () => void;
}): Crumb {
  if (section !== null) return { label: listing ? "Listing" : "Template", onClick: close };
  return back ?? { label: listing ? "Listings" : "Listing templates", onClick: onBack };
}

export function EditorHead({
  detail,
  onBack,
  title,
  meta,
  flush,
  activity,
  back = null,
  actions,
  phoneReview,
  kind = "listing",
}: {
  detail: ListingDetail;
  onBack: () => void;
  title: ReactNode;
  meta: ReactNode;
  flush: () => Promise<Settled>;
  activity?: ReactNode;
  back?: Crumb | null;
  actions?: ReactNode;
  phoneReview?: ReactNode;
  kind?: "listing" | "listing-template";
}) {
  const listing = kind === "listing";
  const isPhone = useIsPhone();
  const inlineActions = isPhone ? null : actions;
  const [alertSlot, setAlertSlot] = useState<HTMLDivElement | null>(null);
  // A phone's section screen: the way back is to the listing, and the head names the section.
  const { section, close } = usePhoneSection(detail.kind);
  const crumb = headCrumb({ section, listing, back, onBack, close });
  const deploy = listing && detail.name !== "" && (
    <>
      {phoneReview}
      <DeployControl name={detail.name} flush={flush} />
    </>
  );
  // Plan P5: a template's pin is Start batch, where a listing has Mark reviewed and Deploy.
  const pins = listing ? deploy : <StartBatchPin template={detail.name} flush={flush} />;

  return (
    <HeadAlertSlot value={isPhone ? alertSlot : null}>
      <div className={headWrapper(section, inlineActions)}>
        {/* One line on the desktop. The AI workflow indicator joins it while a run goes, so a
            wrapping head would jump every drawer below under the pointer: the meta gives way
            first (ellipsis, a million times the title's shrink), then the title. Once saved,
            the meta is the save chip, whose card must not be clipped. With inline actions the
            rule under the head moves to the action row. */}
        <PageHead
          className="page-head--editor flex-nowrap [&>*]:shrink-0 [&>.page-head\_\_meta]:flex [&>.page-head\_\_meta]:items-baseline [&>.page-head\_\_meta]:shrink-[1000000] [&>.page-head\_\_meta]:min-w-0 [&>.page-head\_\_meta]:overflow-hidden [&>.page-head\_\_meta]:whitespace-pre [&>.page-head\_\_meta:has(.save-chip)]:shrink-0 phone:[&>.page-head\_\_meta:has(.save-chip)]:shrink phone-landscape:[&>.page-head\_\_meta:has(.save-chip)]:shrink-[1000] [&>.page-head\_\_meta:has(.save-chip)]:overflow-visible [&>.page-head\_\_name]:shrink [&>.page-head\_\_name]:min-w-0 [&>.page-head\_\_name>.page-head\_\_title]:truncate [&>.page-head\_\_title]:min-w-0 [&>.page-head\_\_title]:overflow-hidden [&>.page-head\_\_title]:text-ellipsis [&>.page-head\_\_title]:whitespace-nowrap [.editor-head--actions>&]:items-center [.editor-head--actions>&]:mb-0 [.editor-head--actions>&]:pb-2 [.editor-head--actions>&]:[border-bottom:none] phone:flex-wrap phone:items-center phone:gap-2 phone:mb-3 phone:pb-3 phone:[.editor-head--section>&]:mb-2 phone:[.editor-head--section>&]:pb-0 phone:[.editor-head--section>&]:[border-bottom:none] phone:[&>.page-head\_\_title]:flex-[1_1_100%] phone:[&>.page-head\_\_title]:whitespace-normal phone:[&>.page-head\_\_title]:wrap-anywhere phone:[&>.page-head\_\_name-edit]:flex-[1_1_100%] phone:[&>.page-head\_\_name-edit]:min-w-0 phone:[&>.page-head\_\_name-edit]:flex-wrap phone:[&>.status-tag]:order-2 phone:[&>.aiflow]:order-2 phone:[&>.page-head\_\_meta]:order-2 phone:[&>.page-head\_\_meta]:flex-[1_1_auto] phone:[&>.page-head\_\_meta]:whitespace-normal phone-landscape:[&>.page-head\_\_meta]:flex-[0_1000_auto] phone-landscape:[&>.page-head\_\_meta]:min-w-0 phone-landscape:[&>.page-head\_\_meta]:mr-auto phone-landscape:[&>.page-head\_\_meta]:whitespace-nowrap phone-landscape:[&>.page-head\_\_meta]:overflow-hidden! phone-landscape:[&>.page-head\_\_meta]:text-ellipsis phone-landscape:flex-nowrap phone-landscape:mb-2 phone-landscape:pb-2 phone-landscape:[&>.status-tag]:flex-none phone-landscape:[&>.aiflow]:flex-none phone-landscape:[&>.aiflow_.aiflow\_\_label]:hidden phone-landscape:[&>.page-head\_\_title]:flex-[0_1_auto] phone-landscape:[&>.page-head\_\_title]:text-lg phone-landscape:[&>.page-head\_\_title]:whitespace-nowrap phone-landscape:[&>.page-head\_\_title]:overflow-hidden phone-landscape:[&>.page-head\_\_title]:text-ellipsis phone-landscape:[&>.page-head\_\_name-edit]:flex-[1_1_0] phone-landscape:[&>.page-head\_\_name-edit]:flex-nowrap"
          crumbs={[crumb]}
          title={section === null ? title : null}
          badges={
            section === null && (
              <>
                {listing && detail.kind === "custom" && (
                  <span className="tag tag-accent">Custom</span>
                )}
                {listing && <StatusTag status={detail.status} />}
                {!listing && isPhone && <span className="tag tag-neutral">Listing template</span>}
              </>
            )
          }
          more={actions}
          moreTitle={detail.name || "Actions"}
          meta={meta}
          after={activity}
          actions={isPhone ? null : deploy}
          actionsClassName="self-center"
        />
        {/* Plan P5: Mark reviewed and Deploy, or Start batch, as round pins beside ⋯. */}
        {isPhone && <PhoneBar listing={listing} section={section} pins={pins} />}
        {isPhone && (
          <div
            className="head-alerts -mt-1 mb-3 empty:hidden [&_.action-row\_\_error]:block [&_.action-row\_\_error]:text-md"
            ref={setAlertSlot}
          />
        )}
        {inlineActions && (
          <div
            className="flex items-center flex-wrap gap-y-1 gap-x-4 mb-4 pb-3 border-b border-b-divider text-md"
            role="group"
            aria-label="Actions"
          >
            {inlineActions}
          </div>
        )}
      </div>
    </HeadAlertSlot>
  );
}

/** A phone's round buttons beside ⋯, and on a section's screen the section's name before them. */
function PhoneBar({
  listing,
  section,
  pins,
}: {
  listing: boolean;
  section: SectionId | null;
  pins: ReactNode;
}) {
  if (!pins && section === null) return null;
  return (
    <PinnedActions
      label={listing ? "Listing actions" : "Template actions"}
      title={section === null ? null : SECTION_LABEL[section]}
    >
      {pins}
    </PinnedActions>
  );
}

type ShellProps = {
  detail: ListingDetail;
  update: (patch: Record<string, unknown>) => void;
  flush: () => void;
  head: ReactNode;
} & (
  | {
      kind?: "listing";
      onDesignChange: (next: DesignMap) => void;
      aiSeo: AiSeoMode;
      /** Where the listing's saves stand, and how to read it again, for the image editor. */
      autosave?: UseAutosave;
    }
  | {
      kind: "listing-template";
      owner: MediaOwner | null;
    }
);

function ShellIssues({
  template,
  issues,
  tab,
  onJumpTo,
  onRemovePosition,
}: {
  template: boolean;
  issues: ListingDetail["issues"];
  tab: Tab | null;
  onJumpTo: (tab: Tab) => void;
  onRemovePosition?: (template: string, placement: string | null) => void;
}) {
  // The list of sections is no tab, so every issue there reads Fix.
  const activeTab = tab ?? "";
  if (!template) {
    return (
      <IssuesBanner
        issues={issues}
        activeTab={activeTab}
        onJumpTo={onJumpTo}
        {...(onRemovePosition === undefined ? {} : { onRemovePosition })}
      />
    );
  }
  const saveWithheld = issues.some((issue) => issue.severity === "block");
  return (
    <IssuesBanner
      issues={issues}
      activeTab={activeTab}
      onJumpTo={onJumpTo}
      subject="listing-template"
      when={
        saveWithheld
          ? "Last complete version is kept until then"
          : "Checked against this template’s own configuration"
      }
    />
  );
}

/** A custom listing's AI Mode looks at its samples, which the Customisation tab makes without
 * changing the listing, so opening Details asks the server again. */
function useCustomAiRecheck(
  detail: ListingDetail,
  tab: Tab | null,
  recheck: (() => void) | undefined,
) {
  const custom = detail.kind === "custom";
  useEffect(() => {
    if (custom && tab === "details") recheck?.();
  }, [custom, tab, recheck]);
}

/** The gallery's picture versions and checks come with the listing, so it is read again after what
 * changes them without saving the listing: its samples' proofs made again or preferred, or a
 * picture file replaced. */
function usePictureChanges(samples: readonly Sample[] | null, refresh: (() => void) | undefined) {
  const proofs = samples?.flatMap((sample) =>
    sample.proofs.map((proof) => `${sample.id}/${proof.id}/${proof.made_at}/${sample.preferred}`),
  );
  const made = proofs?.join() ?? null;
  const assets = useAssetVersion();
  const seen = useRef({ made, assets });
  useEffect(() => {
    const before = seen.current;
    seen.current = { made: made ?? before.made, assets };
    const madeAgain = made !== null && before.made !== null && made !== before.made;
    if (madeAgain || assets !== before.assets) refresh?.();
  }, [made, assets, refresh]);
}

/** A listing template has no image editor, and its gallery no version. */
function autosaveOf(props: ShellProps) {
  return props.kind === "listing-template" ? undefined : props.autosave;
}

function galleryConflictOf(autosave: UseAutosave | undefined): ReactNode {
  if (!autosave?.galleryConflict) return null;
  const { galleryConflict, loadGallery } = autosave;
  return <GalleryConflict message={galleryConflict} onLoad={() => void loadGallery()} />;
}

/** No tab while the image editor covers the page, so its pictures don't queue behind the tab's. */
function unlessCovered(tab: Tab | null, covered: boolean): Tab | null {
  return covered ? null : tab;
}

/** A phone shows no tab but the open section's (plan P2). */
function shownTab(isPhone: boolean, section: SectionId | null, desktop: Tab): Tab | null {
  if (!isPhone) return desktop;
  return section === "design" ? null : section;
}

/** On a desktop a section's address (plan P3) shows the listing on that tab. */
function useAddressedTab(
  isPhone: boolean,
  section: SectionId | null,
  tabs: readonly Tab[],
  setTab: (tab: Tab) => void,
) {
  const [seen, setSeen] = useState<SectionId | null>(null);
  if (isPhone || section === seen) return;
  setSeen(section);
  if (isTab(section) && tabs.includes(section)) setTab(section);
}

/** For an editor that a review opened from an image: the way back there, and at the images'
 * address what a desktop's tab opens on. */
function useReviewedImage(section: SectionId | null) {
  const { search, key: visit } = useLocation();
  const image = new URLSearchParams(search).get("image");
  const place = reviewPlace(search);
  if (image === null || place === null) return {};
  return { reviewUrl: place.to, opensOn: section === "images" ? { image, visit } : null };
}

export function ListingEditorShell(props: ShellProps) {
  const { detail, update, flush, head } = props;
  const { hash } = useLocation();
  const template = props.kind === "listing-template";
  const aiSeo = props.kind === "listing-template" ? null : props.aiSeo;
  const scope = viewScope(template ? "listing-template" : "listing", detail.name);
  const tabs = tabsFor(detail.kind);
  const [desktopTab, setTab] = useShownTab(scope, tabs);
  const isPhone = useIsPhone();
  const [preview, setPreview] = useState<PreviewDesign>(DEFAULT_PREVIEW);
  const artwork = useMemo(
    () => (template ? previewArtwork(preview) : undefined),
    [template, preview],
  );
  const owner = props.kind === "listing-template" ? props.owner : undefined;
  const gallery = useGallery(detail, artwork, owner);
  const autosave = autosaveOf(props);
  const address = usePhoneEditorAddress({
    media: detail.media,
    items: gallery.items,
    // Only a saved listing's images have addresses (useImageEditorRoute).
    images: isPhone && autosave !== undefined && detail.name !== "",
    flush,
  });
  useAddressedTab(isPhone, address.section, tabs, setTab);
  const reviewed = useReviewedImage(address.section);
  const section = shownSection(address, isPhone, detail.kind);
  const tab = shownTab(isPhone, section, desktopTab);
  // A section keeps no scroll of its own (it opens at its top), so the sections list's place
  // survives it and comes back when the section closes (P3).
  useViewScroll(section === null ? scope : null);
  useCustomAiRecheck(detail, tab, aiSeo?.recheck);
  const [openSlot, setOpenSlot] = useState<SlotTarget | null>(null);
  const [previewed, setPreviewed] = useViewState<string | null>(
    scope,
    "previewed",
    null,
    isNullableString,
  );

  function previewColour(colour: string) {
    setPreviewed(colour);
    if (tab !== "variants") pickTab("variants");
  }

  function chooseSlot(tone: Tone) {
    setOpenSlot({ kind: "slot", tone });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function pickTab(next: Tab) {
    flush();
    if (next !== tab) waitUntilQuiet("switch tab");
    if (isPhone) address.openSection(next);
    else setTab(next);
  }

  function commit(patch: Record<string, unknown>) {
    update(patch);
    flush();
  }

  const perOrder = usePerOrder({
    detail,
    tab: tab ?? section ?? "sections",
    commit,
    openCustomisation: () => pickTab("customisation"),
  });
  usePictureChanges(perOrder.samples, autosave?.refresh);
  const galleryConflict = galleryConflictOf(autosave);
  const showImages = useCallback(() => setTab("images"), [setTab]);
  const imageEditor = useImageEditorRoute({
    detail,
    update,
    flush,
    samples: perOrder.samples,
    autosave,
    galleryConflict,
    showImages,
  });
  const shown = unlessCovered(tab, imageEditor.covering);

  const issues = (
    <ShellIssues
      template={template}
      issues={detail.issues}
      tab={tab}
      onJumpTo={pickTab}
      onRemovePosition={(name, placement) =>
        commit({
          template_positions: withoutPosition(detail.template_positions, name, placement),
        })
      }
    />
  );

  const design =
    props.kind === "listing-template" ? (
      <DesignSelect preview={preview} onPreview={setPreview} template={owner?.name ?? null} />
    ) : (
      <ListingArtwork
        kind={detail.kind}
        perOrder={perOrder}
        design={detail.design}
        colours={detail.colors}
        garmentProfile={detail.garment_profile}
        open={openSlot}
        onOpen={setOpenSlot}
        onChange={props.onDesignChange}
        onPreview={previewColour}
      />
    );

  /** The desktop tab's component, which a phone's section mounts unchanged (spec C3). */
  function tabBody(id: Tab | null) {
    return (
      <>
        {id === "variants" && (
          <VariantsTab
            detail={detail}
            onUpdate={update}
            previewed={previewed}
            onPreview={setPreviewed}
            onChooseSlot={chooseSlot}
            {...(artwork === undefined ? {} : { artwork })}
            {...perOrder.variants}
          />
        )}
        {id === "pricing" && <PricingTab detail={detail} onUpdate={update} onFlush={flush} />}
        {id === "images" && (
          <ImagesTab
            detail={detail}
            onUpdate={update}
            onFlush={flush}
            samples={perOrder.samples}
            gallery={gallery}
            {...reviewed}
            {...imageEditor.edit}
            {...(artwork === undefined ? {} : { artwork })}
            {...(owner === undefined ? {} : { owner })}
          />
        )}
        {id === "details" &&
          (aiSeo === null ? (
            <DetailsTab kind="listing-template" detail={detail} onUpdate={update} onFlush={flush} />
          ) : (
            <DetailsTab
              detail={detail}
              onUpdate={update}
              onFlush={flush}
              aiSeo={aiSeo}
              atBody={hash === `#${FIELD.description}`}
            />
          ))}
        {id === "customisation" && (
          <CustomisationTab
            detail={detail}
            onUpdate={update}
            onFlush={flush}
            samples={(custom, onSamples) => (
              <SamplesPanel
                listing={detail.name}
                custom={custom}
                colours={detail.colors}
                media={detail.media}
                onSamples={onSamples}
                beforePrefer={() => autosave?.flush() ?? Promise.resolve()}
                onPreferred={() => autosave?.refresh()}
              />
            )}
          />
        )}
        {id === "messages" && (
          <BuyerMessagesTab detail={detail} onUpdate={update} onFlush={flush} />
        )}
      </>
    );
  }

  const editor = (
    <div className="editor">
      {aiSeo !== null &&
        aiSeo.run.autoNotice &&
        aiSeo.run.busy &&
        createPortal(
          <div
            className="ai-auto-toast phone:top-auto phone:right-3 phone:bottom-[calc(var(--phone-tabbar-h)+var(--space-2))] phone:left-3 phone:w-auto"
            role="status"
          >
            <p>AI Mode is writing a title, tags and a description from this design.</p>
            <button type="button" aria-label="Dismiss" onClick={aiSeo.run.dismissAutoNotice}>
              ×
            </button>
          </div>,
          document.body,
        )}
      {isPhone ? (
        <PhoneEditor
          detail={detail}
          template={template}
          section={section}
          items={gallery.items}
          designs={designPictures(detail, template, perOrder.styleUrl)}
          samples={perOrder.samples}
          proposalWaiting={(aiSeo?.proposal ?? null) !== null}
          head={head}
          conflict={galleryConflict}
          issues={issues}
          body={section === "design" ? design : tabBody(shown)}
        />
      ) : (
        <>
          {head}
          {galleryConflict}
          {issues}
          {design}
          <Tabs
            label="Listing sections"
            className="tabs"
            value={desktopTab}
            onChange={pickTab}
            tabs={tabs.map((id) => {
              const count = sectionIssues(detail.issues, id);
              return {
                id,
                label: (
                  <>
                    {tabLabel(id)}
                    {/* Warning-coloured however many block: none stops the save (ADR-0043). */}
                    {count > 0 && <span className="tab-badge tab-badge--warn">{count}</span>}
                  </>
                ),
              };
            })}
          />
          {tabBody(shown)}
        </>
      )}
      {perOrder.dialog}
      {imageEditor.dialog}
    </div>
  );
  return <PhoneAddressProvider value={address}>{editor}</PhoneAddressProvider>;
}

/** A phone's editor: the list of sections, or the open section on a screen of its own. */
function PhoneEditor({
  section,
  head,
  conflict,
  issues,
  body,
  ...page
}: {
  detail: ListingDetail;
  template: boolean;
  section: SectionId | null;
  items: ComponentProps<typeof SectionsPage>["items"];
  designs: readonly string[];
  samples: ComponentProps<typeof SectionsPage>["samples"];
  proposalWaiting: boolean;
  head: ReactNode;
  conflict: ReactNode;
  issues: ReactNode;
  body: ReactNode;
}) {
  if (section !== null) {
    return (
      <SectionScreen head={head}>
        {conflict}
        {body}
      </SectionScreen>
    );
  }
  return (
    <SectionsPage {...page} head={head}>
      {conflict}
      {issues}
    </SectionsPage>
  );
}

/** The design switch over the picker, or, while the listing designs per order and so has
 * no artwork to choose, over the summary of its setup. */
function ListingArtwork({
  kind,
  perOrder,
  ...strip
}: { kind: ListingDetail["kind"]; perOrder: PerOrder } & ComponentProps<typeof ArtworkStrip>) {
  return (
    <DesignSource kind={kind} lockReason={perOrder.lockReason} onPick={perOrder.pickKind}>
      {kind === "custom" ? (
        <CustomSummary
          styleReference={perOrder.styleReference}
          styleUrl={perOrder.styleUrl}
          stylePreviewUrl={perOrder.stylePreviewUrl}
          styleFullUrl={perOrder.styleFullUrl}
          counts={perOrder.counts}
          onOpen={perOrder.openCustomisation}
        />
      ) : (
        <ArtworkStrip {...strip} />
      )}
    </DesignSource>
  );
}
