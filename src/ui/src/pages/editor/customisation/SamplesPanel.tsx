import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useCallback, useEffect, useRef, useState } from "react";
import { type CustomListing, modelInfo } from "../../../api/customListings";
import { listingDesign, mockupPreviewUrl } from "../../../api/mockupPreviews";
import {
  type Sample,
  type SampleDraft,
  type SampleProof,
  type SamplesPage,
  generateSamples,
  isWorking,
  listSamples,
  openSamplesSession,
  removeSample,
  sampleFileUrl,
  saveSample,
} from "../../../api/samples";
import { Lightbox, type LightboxItem } from "../../../components/Lightbox";
import { useProofColour } from "../../../mockups/useProofColour";
import { PhoneScreen } from "../../../phone/PhoneScreen";
import { useIsPhone } from "../../../phone/usePhone";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { MediaEntry } from "../../../types";
import { imagesUsing } from "../gallerySamples";
import { SampleForm } from "./SampleForm";
import "./samples.css";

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
}: {
  listing: string;
  custom: CustomListing;
  colours: string[];
  /** The listing's gallery, whose mockups each print a sample's proof. */
  media?: readonly MediaEntry[];
  /** The samples as each load, save, removal or run's poll leaves them: the tab's proof
   * mockup previews the first proof. */
  onSamples?: (samples: readonly Sample[]) => void;
}) {
  const [page, setPage] = useState<SamplesPage | null>(null);
  const [error, setError] = useState<string | null>(null);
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

  const act = useCallback(async (call: () => Promise<SamplesPage>) => {
    setError(null);
    try {
      setPage(await call());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    let live = true;
    listSamples(listing).then(
      (loaded) => {
        if (!live) return;
        setPage(loaded);
      },
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [listing]);

  const colour = useProofColour(custom.proof_mockup?.template, colours);

  const report = useRef(onSamples);
  useEffect(() => {
    report.current = onSamples;
  }, [onSamples]);
  const loadedSamples = page?.samples;
  useEffect(() => {
    if (loadedSamples !== undefined) report.current?.(loadedSamples);
  }, [loadedSamples]);

  // The run's proofs land while it works, and nothing pushes them: look again meanwhile,
  // leaving any error on show.
  useEffect(() => {
    if (!working) return;
    const look = () => void listSamples(listing).then(setPage, () => undefined);
    const timer = window.setInterval(look, POLL_MS);
    return () => window.clearInterval(timer);
  }, [listing, working]);

  function generate(cap: string) {
    if (starting) return;
    if (!SPEND.test(cap.trim())) {
      setError("max $ takes an amount in dollars and cents, such as 0.60.");
      return;
    }
    setStarting(true);
    void act(() => generateSamples(listing, cap.trim())).finally(() => setStarting(false));
  }

  const head = (busyBar: boolean) => (
    <div className="lse-dock__head">
      <h2>Samples</h2>
      {busyBar && page && (
        <RunBar
          page={page}
          proofs={(custom.proofs ?? []).length}
          maxSpend={maxSpend ?? page.max_spend}
          onMaxSpend={setMaxSpend}
          starting={starting}
          onGenerate={() => generate(maxSpend ?? page.max_spend)}
          onSession={() =>
            void act(async () => {
              const opened = await openSamplesSession(listing);
              if (opened.session?.link) window.open(opened.session.link, "_blank", "noopener");
              return opened;
            })
          }
        />
      )}
    </div>
  );

  if (listing === "") {
    return (
      <>
        {head(false)}
        <p className="le-help">Save the listing first, then add samples to try its setup on.</p>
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
      {error && (
        <p className="le-error" role="alert">
          {error}
        </p>
      )}
      {page?.run?.error && !working && <p className="le-warn">{page.run.error}</p>}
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
            if (images.length === 0) void act(() => removeSample(listing, current.id));
            else setRemoving({ sample: current, images });
          }}
          onOpen={(proof, kind) => setOpen(itemId(current, proof, kind))}
        />
      ) : (
        page && (
          <p className="le-help">No samples yet. Add one to see what orders will look like.</p>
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
            void act(() => removeSample(listing, removing.sample.id));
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
  onSession,
}: {
  page: SamplesPage;
  proofs: number;
  maxSpend: string;
  onMaxSpend: (value: string) => void;
  starting: boolean;
  onGenerate: () => void;
  onSession: () => void;
}) {
  const working = isWorking(page.run);
  const count = page.samples.length;
  return (
    <div className="ls-runbar">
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
      {working ? (
        <>
          <span className="ls-busy" role="status">
            <span className="ls-busy__dot" aria-hidden="true" />
            {count} × {proofs} proofs
          </span>
          {page.run?.link && (
            <a
              className="le-link"
              href={page.run.link}
              target="_blank"
              rel="noreferrer"
              title="Opens this run's T3 thread while it works"
            >
              Agent session <ArrowSquareOutIcon aria-hidden="true" />
            </a>
          )}
        </>
      ) : (
        <SessionLink session={page.session} disabled={count === 0} onOpen={onSession} />
      )}
      <label className="le-budget" title="The run stops here, retries for failed checks included">
        max $
        <input
          className="input"
          inputMode="decimal"
          value={maxSpend}
          onChange={(e) => onMaxSpend(e.target.value)}
          aria-label="Spending cap for this run"
        />
      </label>
    </div>
  );
}

/** The last run's T3 thread; before any run has one, a button that opens a session. */
function SessionLink({
  session,
  disabled,
  onOpen,
}: {
  session: SamplesPage["session"];
  disabled: boolean;
  onOpen: () => void;
}) {
  if (session?.link)
    return (
      <a
        className="le-link"
        href={session.link}
        target="_blank"
        rel="noreferrer"
        title={`Last run ${ranAt(session.ended_at ?? session.queued_at)}. Opens its T3 thread`}
      >
        Agent session <ArrowSquareOutIcon aria-hidden="true" />
      </a>
    );
  return (
    <button
      type="button"
      className="le-link"
      disabled={disabled}
      onClick={onOpen}
      title="Opens the design skill on these samples in T3 Code"
    >
      Agent session <ArrowSquareOutIcon aria-hidden="true" />
    </button>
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
    return <span className="le-help">{question.type === "photo" ? "No photo" : "Left blank"}</span>;
  if (question.type !== "photo") return <strong>{value}</strong>;
  return (
    <img
      src={sampleFileUrl(listing, sample.id, value, sample.saved_at, "thumbnail")}
      alt="Sample photo"
    />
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
}: {
  listing: string;
  sample: Sample;
  custom: CustomListing;
  colour: string | null;
  working: boolean;
  onEdit: () => void;
  onRemove: () => void;
  onOpen: (proof: SampleProof, kind: "design" | "mockup") => void;
}) {
  return (
    <div className="ls-detail ls-detail--dock">
      <dl className="ls-answers">
        {custom.questions.map((q) => (
          <div key={q.id} className="ls-answer">
            <dt>{q.label}</dt>
            <dd>
              <Answer listing={listing} sample={sample} question={q} />
            </dd>
          </div>
        ))}
        <div className="ls-answer__btns">
          <button type="button" className="le-link" onClick={onEdit} disabled={working}>
            <PencilSimpleIcon aria-hidden="true" /> Edit inputs
          </button>
          <button type="button" className="le-link ls-danger" onClick={onRemove} disabled={working}>
            <TrashIcon aria-hidden="true" /> Remove
          </button>
        </div>
      </dl>
      <div className={working ? "ls-detail__proofs ls-detail__proofs--busy" : "ls-detail__proofs"}>
        {sample.proofs.length ? (
          sample.proofs.map((proof) => {
            const label = modelInfo(proof.model).label;
            const mockup = mockupOf(listing, sample, proof, custom, colour);
            return (
              <figure key={proof.id} className="ls-proof ls-proof--dock">
                <span className="ls-proof__pair">
                  <button
                    type="button"
                    className="ls-proof__art ls-open"
                    onClick={() => onOpen(proof, "design")}
                    aria-label={`Open ${label} design`}
                  >
                    <img src={designOf(listing, sample, proof)} alt="" />
                  </button>
                  {mockup && (
                    <button
                      type="button"
                      className="ls-proof__mock ls-open"
                      onClick={() => onOpen(proof, "mockup")}
                      aria-label={`Open ${label} mockup`}
                    >
                      <img src={mockup} alt="" />
                    </button>
                  )}
                </span>
                <figcaption>
                  {label}
                  {proof.warning && !working && <span className="le-warn">{proof.warning}</span>}
                </figcaption>
              </figure>
            );
          })
        ) : (
          <p className="ls-detail__empty">Not generated yet. Press Generate to see its proofs.</p>
        )}
      </div>
    </div>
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
    <div className="ls-strip" role="listbox" aria-label="Samples">
      {samples.map((s) => {
        const first = s.proofs[0];
        const photo = photoOf(s, custom);
        const warned = s.proofs.some((p) => p.warning);
        return (
          <button
            key={s.id}
            type="button"
            role="option"
            aria-selected={s.id === selected}
            className={s.id === selected ? "ls-thumb ls-thumb--on" : "ls-thumb"}
            onClick={() => onSelect(s.id)}
            title={s.label}
          >
            <span className={working ? "ls-thumb__face ls-thumb__face--busy" : "ls-thumb__face"}>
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
                    className="ls-thumb__photo-only"
                    src={sampleFileUrl(listing, s.id, photo, s.saved_at, "thumbnail")}
                    alt=""
                  />
                )
              )}
              {!first && <span className="ls-thumb__badge">Not run</span>}
              {warned && !working && (
                <span className="ls-thumb__warn" aria-label="A proof failed a check" role="img">
                  <WarningIcon weight="fill" />
                </span>
              )}
            </span>
            <span className="ls-thumb__label">{s.label}</span>
          </button>
        );
      })}
      <button type="button" className="ls-thumb ls-thumb--add" onClick={onAdd} disabled={working}>
        <span className="ls-thumb__face" aria-hidden="true">
          <PlusIcon weight="bold" />
        </span>
        <span className="ls-thumb__label">Add sample</span>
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
      const design = {
        id: itemId(s, proof, "design"),
        label: `${label} · design`,
        url: designOf(listing, s, proof),
      };
      const mockup = mockupOf(listing, s, proof, custom, colour);
      if (mockup === null) return [design];
      const on = colour ? ` on ${colourName(colour)}` : "";
      return [
        design,
        { id: itemId(s, proof, "mockup"), label: `${label} · mockup${on}`, url: mockup },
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

function designOf(listing: string, s: Sample, proof: SampleProof): string {
  return sampleFileUrl(listing, s.id, proofFile(proof), proof.made_at);
}

/** The proof on the listing's proof mockup in its first colour; none until one is chosen. */
function mockupOf(
  listing: string,
  s: Sample,
  proof: SampleProof,
  custom: CustomListing,
  colour: string | null,
): string | null {
  const choice = custom.proof_mockup;
  if (!choice) return null;
  const design = listingDesign(listing, `samples/${s.id}/${proofFile(proof)}`);
  const url = mockupPreviewUrl(design, choice.template, colour, choice.position ?? null);
  return `${url}&v=${encodeURIComponent(proof.made_at)}`;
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

function ranAt(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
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
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p>
        {`${count} print${images.length === 1 ? "s" : ""} its proof: ${images.join(", ")}. Choose another sample for ${images.length === 1 ? "it" : "them"} on the Listing Images tab before you deploy.`}
      </p>
    </ConfirmDialog>
  );
}
