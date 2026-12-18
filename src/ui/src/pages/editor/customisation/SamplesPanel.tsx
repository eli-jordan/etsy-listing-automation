import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { StarIcon } from "@phosphor-icons/react/dist/csr/Star";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { errorMessage } from "../../../errors";
import { loadFailure, showAnswer, useData } from "../../../shell/query";
import { client, dataOf } from "../../../api/client";
import { type CustomListing, modelInfo } from "../../../api/customListings";
import {
  listingDesign,
  type MockupPreviewScale,
  mockupPreviewUrl,
} from "../../../api/mockupPreviews";
import {
  type Sample,
  type SampleDraft,
  type SampleProof,
  type SamplesPage,
  isWorking,
  listingPath,
  preferProof,
  preferredProof,
  sampleFileUrl,
  saveSample,
} from "../../../api/samples";
import { Lightbox, type LightboxItem } from "../../../components/Lightbox";
import { ZoomImage } from "../../../components/ZoomImage";
import { useProofColour } from "../../../mockups/useProofColour";
import { PhoneScreen } from "../../../phone/PhoneScreen";
import { useIsPhone } from "../../../phone/usePhone";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { MediaEntry } from "../../../types";
import { imagesUsing } from "../gallerySamples";
import { SampleForm } from "./SampleForm";
import "./samples.css";
import { LINK } from "./ui";
import { ErrorText } from "../../../components/ui/ErrorText";

/** A proof's check failure, or the run's error. */
const WARN =
  "mx-0 mt-[2px] mb-0 block rounded-[4px] bg-[color-mix(in_srgb,var(--color-warning)_22%,transparent)] px-[6px] py-[2px] text-sm text-warning-ink";
/** A proof that opens the lightbox: the design on checks, or its mockup. */
const PROOF =
  "grid aspect-square w-full cursor-zoom-in place-items-center overflow-hidden rounded-sm [border:0] p-0 [font:inherit] hover:[outline:2px_solid_var(--color-accent)] hover:[outline-offset:1px]";
/** The selected sample's proofs, one per row on an upright phone. */
const PROOFS =
  "grid grid-cols-[1fr_1fr] gap-3 phone:grid-cols-[minmax(0,1fr)] phone-landscape:grid-cols-[1fr_1fr]";
const THUMB =
  "flex w-[60px] min-w-0 flex-none cursor-pointer flex-col gap-[3px] [border:0] [background:none] p-0 text-left [font:inherit] text-inherit";
const FACE = "relative grid h-[60px] w-[60px] place-items-center overflow-hidden rounded-sm";
const THUMB_LABEL = "block w-full truncate text-xs leading-[1.25]";

/** What max $ takes: dollars, with at most two places of cents. */
const SPEND = /^\d+(\.\d{1,2})?$/;
const POLL_MS = 2000;

/**
 * The Customisation tab's samples dock (interactions, *Samples*): **Generate**, **Agent
 * session** and **max $** beside the heading; the selected sample's inputs, then each proof
 * as its design beside its mockup; the strip that selects a sample; and Add sample / Edit
 * inputs, built from `custom`'s current questions. Designs and mockups open the app's
 * `Lightbox` over every sample's proofs.
 */
export function SamplesPanel({
  listing,
  custom,
  colours,
  media = [],
  onSamples,
  beforePrefer,
  onPreferred,
}: {
  listing: string;
  custom: CustomListing;
  colours: string[];
  /** The listing's gallery, whose mockups each print a sample's proof. */
  media?: readonly MediaEntry[];
  /** The samples as each load, save, removal or run's poll leaves them: the tab's proof
   * mockup previews the first proof. */
  onSamples?: (samples: readonly Sample[]) => void;
  /** Settles the listing's unsaved edits before a preference moves its gallery images. */
  beforePrefer?: () => Promise<unknown>;
  /** A sample's preferred proof changed: the server moved the gallery's images of it, and the
   * listing's checks changed with them. */
  onPreferred?: () => void;
}) {
  const queryKey = ["samples-page", listing];
  // The run's proofs land while it works, and nothing pushes them: look again meanwhile,
  // leaving any error on show.
  const read = useData<SamplesPage>({
    queryKey,
    queryFn: () => dataOf(client.GET("/api/listings/{name}/samples", listingPath(listing))),
    refetchInterval: (query) => (isWorking(query.state.data?.run ?? null) ? POLL_MS : false),
    // Another tab may have saved a sample or a preference meanwhile.
    meta: { refresh: "page" },
  });
  const page = read.data ?? null;
  const setPage = (next: SamplesPage) => showAnswer(["samples-page", listing], next);
  const [actionError, setError] = useState<string | null>(null);
  const error = actionError ?? (loadFailure(read) || null);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<SampleDraft | null>(null);
  const [maxSpend, setMaxSpend] = useState<string | null>(null);
  // The open slide by id: polling rebuilds the slides, and an index would drift to another.
  const [open, setOpen] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [actualSize, setActualSize] = useState(false);
  const [removing, setRemoving] = useState<{ sample: Sample; images: string[] } | null>(null);
  const working = isWorking(page?.run ?? null);
  const phone = useIsPhone();

  const act = useCallback(
    async (call: () => Promise<SamplesPage>) => {
      setError(null);
      try {
        showAnswer(["samples-page", listing], await call());
      } catch (e) {
        setError(errorMessage(e));
      }
    },
    [listing],
  );
  const remove = (sample: string) =>
    act(() =>
      dataOf(
        client.DELETE("/api/listings/{name}/samples/{sample}", {
          params: { path: { name: listing, sample } },
        }),
      ),
    );

  // **Preferred**: the server moves the gallery's images of the sample to it, since only that
  // proof prints.
  const prefer = (sample: string, proof: string) =>
    act(async () => {
      await beforePrefer?.();
      const next = await preferProof(listing, sample, proof);
      onPreferred?.();
      return next;
    });

  const colour = useProofColour(custom.proof_mockup?.template, colours);

  const report = useEffectEvent((samples: readonly Sample[]) => onSamples?.(samples));
  const loadedSamples = page?.samples;
  useEffect(() => {
    if (loadedSamples !== undefined) report(loadedSamples);
  }, [loadedSamples]);

  function generate(cap: string) {
    if (starting) return;
    if (!SPEND.test(cap.trim())) {
      setError("max $ takes an amount in dollars and cents, such as 0.60.");
      return;
    }
    setStarting(true);
    // **Generate**: one design run over every sample, spending at most `cap` dollars.
    const body = { max_spend: cap.trim() };
    void act(() =>
      dataOf(client.POST("/api/listings/{name}/samples/runs", { ...listingPath(listing), body })),
    ).finally(() => setStarting(false));
  }

  const head = (busyBar: boolean) => (
    <div className="flex items-center gap-[10px] phone:flex-wrap [&_h2]:m-0 [&_h2]:text-lg">
      <h2>Samples</h2>
      {busyBar && page && (
        <RunBar
          page={page}
          proofs={(custom.proofs ?? []).length}
          maxSpend={maxSpend ?? page.max_spend}
          onMaxSpend={setMaxSpend}
          starting={starting}
          onGenerate={() => generate(maxSpend ?? page.max_spend)}
        />
      )}
    </div>
  );

  if (listing === "") {
    return (
      <>
        {head(false)}
        <p className="hint block">Save the listing first, then add samples to try its setup on.</p>
      </>
    );
  }

  const form = (inSheet: boolean) => {
    if (draft === null) return null;
    const editing = page?.samples.find((s) => s.id === draft.id);
    const photo = editing && photoOf(editing, custom);
    return (
      <SampleForm
        key={draft.id ?? "new"}
        questions={custom.questions}
        initial={draft}
        photoUrl={
          editing && photo
            ? sampleFileUrl(listing, editing.id, photo, editing.saved_at, "thumbnail")
            : null
        }
        onCancel={() => setDraft(null)}
        onSave={async (saved) => {
          const next = await saveSample(listing, saved);
          setPage(next);
          setSelected(saved.id ?? next.samples[next.samples.length - 1]?.id ?? null);
          setDraft(null);
        }}
        inSheet={inSheet}
      />
    );
  };

  // A phone opens the form as a full-screen sheet over the panel (interactions, *Phone*).
  if (draft !== null && !phone) {
    return (
      <>
        {head(false)}
        {form(false)}
      </>
    );
  }

  const samples = page?.samples ?? [];
  const current = samples.find((s) => s.id === selected) ?? samples[0];
  const items = lightboxItems(listing, samples, custom, colour);
  const openIndex = open === null ? -1 : items.findIndex((item) => item.id === open);
  const blank = () => blankDraft(samples.length);

  return (
    <>
      {head(true)}
      {error && <ErrorText className="mt-[6px]">{error}</ErrorText>}
      {page?.run?.error && !working && <p className={WARN}>{page.run.error}</p>}
      {current ? (
        <SampleDetail
          listing={listing}
          sample={current}
          custom={custom}
          colour={colour}
          working={working}
          onEdit={() =>
            setDraft({
              id: current.id,
              label: current.label,
              answers: textAnswers(current, custom),
              photo: null,
            })
          }
          onRemove={() => {
            const images = imagesUsing(media, current.id);
            if (images.length === 0) void remove(current.id);
            else setRemoving({ sample: current, images });
          }}
          onOpen={(proof, kind) => setOpen(itemId(current, proof, kind))}
          onPrefer={(proof) => void prefer(current.id, proof.id)}
        />
      ) : (
        page && (
          <p className="hint block">No samples yet. Add one to see what orders will look like.</p>
        )
      )}
      {page && (
        <SampleStrip
          listing={listing}
          samples={samples}
          custom={custom}
          selected={current?.id ?? null}
          working={working}
          onSelect={setSelected}
          onAdd={() => setDraft(blank())}
        />
      )}
      {draft !== null && (
        <PhoneScreen
          title={draft.id === null ? "Add sample" : "Edit sample"}
          onClose={() => setDraft(null)}
          className="ls-form-sheet"
          done={false}
        >
          {form(true)}
        </PhoneScreen>
      )}
      {openIndex >= 0 && (
        <Lightbox
          items={items}
          index={openIndex}
          actualSize={actualSize}
          onActualSizeChange={setActualSize}
          onIndexChange={(index) => setOpen(items[index]?.id ?? null)}
          onClose={() => setOpen(null)}
        />
      )}
      {removing !== null && (
        <RemoveUsedSampleDialog
          sample={removing.sample}
          images={removing.images}
          onConfirm={() => {
            setRemoving(null);
            void remove(removing.sample.id);
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </>
  );
}

function RunBar({
  page,
  proofs,
  maxSpend,
  onMaxSpend,
  starting,
  onGenerate,
}: {
  page: SamplesPage;
  proofs: number;
  maxSpend: string;
  onMaxSpend: (value: string) => void;
  starting: boolean;
  onGenerate: () => void;
}) {
  const working = isWorking(page.run);
  const count = page.samples.length;
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap phone:basis-full phone:flex-wrap [&_.btn]:whitespace-nowrap">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={working || starting || count === 0}
        onClick={onGenerate}
        title={`Make ${proofs} proofs for each of the ${count} samples`}
      >
        <PlayIcon weight="fill" aria-hidden="true" />
        {working ? "Generating…" : "Generate"}
      </button>
      {working && (
        <span className="inline-flex items-center gap-[6px] text-sm text-neutral-700" role="status">
          <span
            className="h-[8px] w-[8px] animate-[ls-pulse_1.4s_ease-in-out_infinite] rounded-[99px] bg-accent-400"
            aria-hidden="true"
          />
          {count} × {proofs} proofs
        </span>
      )}
      {page.thread?.link && (
        <a
          className={`${LINK} text-md no-underline`}
          href={page.thread.link}
          target="_blank"
          rel="noreferrer"
          title="Opens the listing's T3 thread, which every Generate goes into"
        >
          Agent session <ArrowSquareOutIcon aria-hidden="true" />
        </a>
      )}
      <label
        className="ml-auto inline-flex items-center gap-[6px] text-sm text-ink-muted"
        title="The run stops here, retries for failed checks included"
      >
        max $
        <input
          className="input w-[44px] p-[3px_6px] text-sm tabular-nums phone:w-[58px]"
          inputMode="decimal"
          value={maxSpend}
          onChange={(e) => onMaxSpend(e.target.value)}
          aria-label="Spending cap for this run"
        />
      </label>
    </div>
  );
}

function Answer({
  listing,
  sample,
  question,
}: {
  listing: string;
  sample: Sample;
  question: CustomListing["questions"][number];
}) {
  const value = sample.answers[question.id];
  if (!value)
    return (
      <span className="hint block">{question.type === "photo" ? "No photo" : "Left blank"}</span>
    );
  if (question.type !== "photo") return <strong>{value}</strong>;
  return (
    <ZoomImage
      full={sampleFileUrl(listing, sample.id, value, sample.saved_at)}
      preview={sampleFileUrl(listing, sample.id, value, sample.saved_at, "editor")}
      placeholder={sampleFileUrl(listing, sample.id, value, sample.saved_at, "thumbnail")}
      label={`${sample.label}'s photo`}
    >
      <img
        src={sampleFileUrl(listing, sample.id, value, sample.saved_at, "thumbnail")}
        alt="Sample photo"
      />
    </ZoomImage>
  );
}

function SampleDetail({
  listing,
  sample,
  custom,
  colour,
  working,
  onEdit,
  onRemove,
  onOpen,
  onPrefer,
}: {
  listing: string;
  sample: Sample;
  custom: CustomListing;
  colour: string | null;
  working: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onOpen: (proof: SampleProof, kind: "design" | "mockup") => void;
  onPrefer: (proof: SampleProof) => void;
}) {
  const preferred = preferredProof(sample);
  return (
    <div className="flex flex-col gap-3">
      <dl className="m-0 flex flex-col gap-[6px] border-b border-b-divider pb-2 text-md [&_dd]:[margin:1px_0_0] [&_dd_img]:block [&_dd_img]:h-[48px] [&_dd_img]:w-[48px] [&_dd_img]:rounded-[4px] [&_dd_img]:object-cover [&_dt]:text-xs [&_dt]:text-ink-soft">
        {custom.questions.map((q) => (
          <div key={q.id}>
            <dt>{q.label}</dt>
            <dd>
              <Answer listing={listing} sample={sample} question={q} />
            </dd>
          </div>
        ))}
        <div className="flex gap-3 text-sm">
          <button
            type="button"
            className={`${LINK} text-[length:inherit]`}
            onClick={onEdit}
            disabled={working}
          >
            <PencilSimpleIcon aria-hidden="true" /> Edit inputs
          </button>
          <button
            type="button"
            className={`${LINK} text-[length:inherit] text-ink-soft`}
            onClick={onRemove}
            disabled={working}
          >
            <TrashIcon aria-hidden="true" /> Remove
          </button>
        </div>
      </dl>
      <div className={working ? `${PROOFS} [&_img]:opacity-30` : PROOFS}>
        {sample.proofs.length ? (
          sample.proofs.map((proof) => {
            const label = modelInfo(proof.model).label;
            const mockup = mockupOf(listing, sample, proof, custom, colour, "tile");
            return (
              <figure key={proof.id} className="m-0 flex flex-col gap-[4px] text-sm text-ink-muted">
                <span className="grid grid-cols-[1fr_1fr] gap-[4px]">
                  <button
                    type="button"
                    className={`${PROOF} [background:repeating-conic-gradient(var(--color-neutral-200)_0_25%,var(--color-neutral-100)_0_50%)_0_0/12px_12px] [&_img]:max-h-[92%] [&_img]:max-w-[88%] [&_img]:object-contain [&_img]:[transition:opacity_160ms]`}
                    onClick={() => onOpen(proof, "design")}
                    aria-label={`Open ${label} design`}
                  >
                    <img src={designOf(listing, sample, proof, "editor")} alt="" />
                  </button>
                  {mockup && (
                    <button
                      type="button"
                      className={`${PROOF} [&_img]:h-full [&_img]:w-full [&_img]:object-cover`}
                      onClick={() => onOpen(proof, "mockup")}
                      aria-label={`Open ${label} mockup`}
                    >
                      <img src={mockup} alt="" />
                    </button>
                  )}
                </span>
                <figcaption className="flex flex-wrap items-center gap-x-2">
                  {label}
                  {sample.proofs.length > 1 && (
                    <PreferButton
                      preferred={proof.id === preferred?.id}
                      label={label}
                      disabled={working}
                      onPrefer={() => onPrefer(proof)}
                    />
                  )}
                  {proof.warning && !working && <span className={WARN}>{proof.warning}</span>}
                </figcaption>
              </figure>
            );
          })
        ) : (
          <p className="col-span-full m-0 rounded-sm bg-neutral-200 p-3 text-md">
            Not generated yet. Press Generate to see its proofs.
          </p>
        )}
      </div>
    </div>
  );
}

/** Marks the proof mockups and the layer editor print; the preferred one shows a filled star. */
function PreferButton({
  preferred,
  label,
  disabled,
  onPrefer,
}: {
  preferred: boolean;
  label: string;
  disabled: boolean;
  onPrefer: () => void;
}) {
  return (
    <button
      type="button"
      className={`${LINK} text-[length:inherit] ${preferred ? "text-accent" : "text-ink-soft"}`}
      aria-pressed={preferred}
      aria-label={preferred ? `${label} is preferred` : `Prefer ${label}`}
      title={
        preferred ? "Mockups and the image editor print this proof" : "Print this proof instead"
      }
      disabled={disabled}
      onClick={() => {
        if (!preferred) onPrefer();
      }}
    >
      <StarIcon aria-hidden="true" weight={preferred ? "fill" : "regular"} />
      {preferred ? "Preferred" : "Prefer"}
    </button>
  );
}

function SampleStrip({
  listing,
  samples,
  custom,
  selected,
  working,
  onSelect,
  onAdd,
}: {
  listing: string;
  samples: Sample[];
  custom: CustomListing;
  selected: string | null;
  working: boolean;
  onSelect: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <div
      className="flex gap-[8px] overflow-x-auto border-t border-t-divider px-[2px] pt-2 pb-[4px]"
      role="listbox"
      aria-label="Samples"
    >
      {samples.map((s) => {
        const first = preferredProof(s);
        const photo = photoOf(s, custom);
        const warned = s.proofs.some((p) => p.warning);
        return (
          <button
            key={s.id}
            type="button"
            role="option"
            aria-selected={s.id === selected}
            className={THUMB}
            onClick={() => onSelect(s.id)}
            title={s.label}
          >
            <span
              className={[
                FACE,
                "border-2 [background:repeating-conic-gradient(var(--color-neutral-200)_0_25%,var(--color-neutral-100)_0_50%)_0_0/10px_10px]",
                s.id === selected ? "border-accent" : "border-transparent",
                first && "[&_img]:max-h-[90%] [&_img]:max-w-[86%] [&_img]:object-contain",
                first && working && "[&_img]:opacity-30",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {first ? (
                <img
                  src={sampleFileUrl(
                    listing,
                    s.id,
                    `proofs/${first.id}.png`,
                    first.made_at,
                    "thumbnail",
                  )}
                  alt=""
                />
              ) : (
                photo && (
                  <img
                    className="h-full max-h-none w-full max-w-none object-cover opacity-55"
                    src={sampleFileUrl(listing, s.id, photo, s.saved_at, "thumbnail")}
                    alt=""
                  />
                )
              )}
              {!first && (
                <span className="absolute right-[3px] bottom-[3px] left-[3px] rounded-[3px] bg-[color-mix(in_srgb,var(--color-bg)_88%,transparent)] py-[1px] text-center text-2xs font-bold">
                  Not run
                </span>
              )}
              {warned && !working && (
                <span
                  className="absolute top-[2px] right-[2px] text-md text-warning [filter:drop-shadow(0_0_1px_var(--color-bg))]"
                  aria-label="A proof failed a check"
                  role="img"
                >
                  <WarningIcon weight="fill" />
                </span>
              )}
            </span>
            <span
              className={`${THUMB_LABEL} ${s.id === selected ? "font-semibold text-text" : "text-ink-muted"}`}
            >
              {s.label}
            </span>
          </button>
        );
      })}
      <button type="button" className={`group ${THUMB}`} onClick={onAdd} disabled={working}>
        <span
          className={`${FACE} border-[1.5px] border-dashed border-ink-30 [background:none] text-lg text-ink-soft group-hover:border-accent group-hover:text-accent-700`}
          aria-hidden="true"
        >
          <PlusIcon weight="bold" />
        </span>
        <span className={`${THUMB_LABEL} text-ink-muted`}>Add sample</span>
      </button>
    </div>
  );
}

/** Every sample's proofs as slides, each design then its mockup, sample by sample, so the
 * arrows walk through all of them (interactions, *Samples*). */
function lightboxItems(
  listing: string,
  samples: Sample[],
  custom: CustomListing,
  colour: string | null,
): LightboxItem[] {
  return samples.flatMap((s) =>
    s.proofs.flatMap((proof) => {
      const label = `${s.label} · ${modelInfo(proof.model).label}`;
      const design: LightboxItem = {
        id: itemId(s, proof, "design"),
        label: `${label} · design`,
        url: designOf(listing, s, proof, "editor"),
        fullUrl: designOf(listing, s, proof, "file"),
        placeholderUrl: designOf(listing, s, proof, "thumbnail"),
      };
      const mockup = mockupOf(listing, s, proof, custom, colour, "editor");
      if (mockup === null) return [design];
      const on = colour ? ` on ${colourName(colour)}` : "";
      const placeholderUrl = mockupOf(listing, s, proof, custom, colour, "tile");
      return [
        design,
        {
          id: itemId(s, proof, "mockup"),
          label: `${label} · mockup${on}`,
          url: mockup,
          fullUrl: mockupOf(listing, s, proof, custom, colour, "full") ?? mockup,
          ...(placeholderUrl === null ? {} : { placeholderUrl }),
        },
      ];
    }),
  );
}

const blankDraft = (count: number): SampleDraft => ({
  id: null,
  label: `Sample ${count + 1}`,
  answers: {},
  photo: null,
});

const itemId = (s: Sample, proof: SampleProof, kind: "design" | "mockup") =>
  `${s.id}-${proof.id}-${kind}`;

const proofFile = (proof: SampleProof) => `proofs/${proof.id}.png`;

function designOf(
  listing: string,
  s: Sample,
  proof: SampleProof,
  size: "file" | "thumbnail" | "editor" = "editor",
): string {
  return sampleFileUrl(listing, s.id, proofFile(proof), proof.made_at, size);
}

/** The proof on the listing's proof mockup in its first colour; none until one is chosen. */
function mockupOf(
  listing: string,
  s: Sample,
  proof: SampleProof,
  custom: CustomListing,
  colour: string | null,
  scale: MockupPreviewScale = "editor",
): string | null {
  const choice = custom.proof_mockup;
  if (!choice) return null;
  const design = listingDesign(listing, `samples/${s.id}/${proofFile(proof)}`);
  return mockupPreviewUrl(design, choice.template, colour, choice.position ?? null, {
    scale,
    version: proof.made_at,
  });
}

/** A listing colour as the lightbox names it: `blue-jean` → "Blue Jean". */
function colourName(colour: string): string {
  return colour.replace(/-/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

function photoOf(s: Sample, custom: CustomListing): string | undefined {
  const question = custom.questions.find((q) => q.type === "photo");
  return question ? s.answers[question.id] : undefined;
}

function textAnswers(s: Sample, custom: CustomListing): Record<string, string> {
  const photos = new Set(custom.questions.filter((q) => q.type === "photo").map((q) => q.id));
  return Object.fromEntries(Object.entries(s.answers).filter(([id]) => !photos.has(id)));
}

/** Removing a sample a gallery image prints leaves that image without one: the deploy then
 * waits until another sample is chosen for it on the Listing Images tab. */
export function RemoveUsedSampleDialog({
  sample,
  images,
  onConfirm,
  onCancel,
}: {
  sample: Sample;
  images: string[];
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const count = images.length === 1 ? "1 listing image" : `${images.length} listing images`;
  return (
    <ConfirmDialog
      title={`Remove ${sample.label}?`}
      confirmLabel="Remove sample"
      danger
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p>
        {`${count} print${images.length === 1 ? "s" : ""} its proof: ${images.join(", ")}. Choose another sample for ${images.length === 1 ? "it" : "them"} on the Listing Images tab before you deploy.`}
      </p>
    </ConfirmDialog>
  );
}
