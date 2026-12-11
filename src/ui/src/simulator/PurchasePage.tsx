// The fake checkout: one of the workspace's deployed listings, custom or stock, a variant, a
// custom listing's own questions, and a note to the seller.
import { useState } from "react";
import { Segmented } from "../components/ui/Segmented";
import { errorMessage } from "../errors";
import { useData } from "../shell/query";
import { getListings, purchase, type Listing, type Question } from "./api";
import type { Say } from "./events";
import { onLink } from "./navigation";

export function PurchasePage({ say }: { say: Say }) {
  const read = useData({ queryKey: ["sim-listings"], queryFn: getListings });
  const listings = read.data;
  const failed = read.error ? errorMessage(read.error) : "";

  return (
    <div className="sim-page">
      <div className="sim-form">
        <a className="sim-link" href="/messages" onClick={onLink("/messages")}>
          ← Inbox
        </a>
        <h1 className="sim-h1">New buyer purchase</h1>
        <p className="sim-muted">
          Makes a fake Etsy receipt in the test app and takes it in straight away. Nothing is sold
          or charged on Etsy. A stock order goes to Printify and waits for your approval.
        </p>
        {failed && <p className="sim-error">{failed}</p>}
        {listings && listings.length === 0 && (
          <p className="sim-error">
            The simulator's workspace has no deployed listing. Deploy one on the live app, then
            restart the simulator with --reset to copy it in.
          </p>
        )}
        {listings && listings.length > 0 && <Checkout listings={listings} say={say} />}
      </div>
    </div>
  );
}

type Kind = "custom" | "stock";

const KINDS: { value: Kind; name: string }[] = [
  { value: "custom", name: "Custom" },
  { value: "stock", name: "Regular" },
];

function ofKind(listings: Listing[], kind: Kind): Listing[] {
  return listings.filter((l) => l.custom === (kind === "custom"));
}

function Checkout({ listings, say }: { listings: Listing[]; say: Say }) {
  const [kind, setKind] = useState<Kind>(
    ofKind(listings, "custom").length > 0 ? "custom" : "stock",
  );
  const choices = ofKind(listings, kind);
  const [name, setName] = useState(choices[0]?.name ?? "");
  const listing = choices.find((l) => l.name === name) ?? choices[0];
  const colours = [...new Set(listing?.variants.map((v) => v.colour))];
  const [buyer, setBuyer] = useState("Maya R.");
  const [country, setCountry] = useState<"GB" | "US">("GB");
  const [colour, setColour] = useState(colours[0] ?? "");
  const sizes = listing?.variants.filter((v) => v.colour === colour).map((v) => v.size) ?? [];
  const [size, setSize] = useState(sizes[0] ?? "");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [photo, setPhoto] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [skipDesign, setSkipDesign] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!listing) return null;

  const pickListing = (next: string) => {
    const chosen = listings.find((l) => l.name === next);
    setName(next);
    setAnswers({});
    setPhoto(null);
    const first = chosen?.variants[0];
    setColour(first?.colour ?? "");
    setSize(first?.size ?? "");
  };
  const pickKind = (next: Kind) => {
    setKind(next);
    pickListing(ofKind(listings, next)[0]?.name ?? "");
  };
  const pickColour = (next: string) => {
    setColour(next);
    const fits = listing.variants.filter((v) => v.colour === next).map((v) => v.size);
    if (!fits.includes(size)) setSize(fits[0] ?? "");
  };
  const photoQuestion = listing.questions.find((q) => q.type === "photo");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      const bought = await purchase({
        listing: listing.name,
        buyer,
        country,
        colour,
        size,
        answers,
        note,
        photo: photo && photoQuestion ? { question: photoQuestion.id, file: photo } : null,
        skipDesign: listing.custom && skipDesign,
      });
      say({
        text: bought.taken_in
          ? `Fake receipt #${bought.receipt} taken in; ${startedText(listing, skipDesign)}.`
          : `Fake receipt #${bought.receipt} made; intake didn't finish, so the hourly run takes it in.`,
        error: !bought.taken_in,
      });
      // A full load: Chrome injects the extension's content script only when a page loads.
      setTimeout(() => location.assign(`/messages/${bought.receipt}`), 1200);
    } catch (error) {
      say({ text: errorMessage(error), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="sim-fields-stack" onSubmit={(event) => void submit(event)}>
      <fieldset className="card sim-fields">
        <legend>Buyer</legend>
        <div className="field">
          <label htmlFor="sim-buyer">Name</label>
          <input
            id="sim-buyer"
            className="input"
            value={buyer}
            onChange={(e) => setBuyer(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="sim-country">Ships to</label>
          <select
            id="sim-country"
            value={country}
            onChange={(e) => setCountry(e.target.value as "GB" | "US")}
          >
            <option value="GB">United Kingdom</option>
            <option value="US">United States</option>
          </select>
        </div>
      </fieldset>
      <fieldset className="card sim-fields">
        <legend>What they bought</legend>
        <div className="field sim-span">
          <span>Kind of listing</span>
          <Segmented
            label="Kind of listing"
            value={kind}
            onChange={pickKind}
            options={KINDS.map(({ value, name }) => {
              const count = ofKind(listings, value).length;
              return count > 0
                ? { value, label: `${name} (${count})` }
                : {
                    value,
                    label: name,
                    disabled: true,
                    title: `No ${name.toLowerCase()} listing is deployed`,
                  };
            })}
          />
        </div>
        <div className="field sim-span">
          <label htmlFor="sim-listing">
            {kind === "custom" ? "Custom listing" : "Regular listing"}
          </label>
          <select
            id="sim-listing"
            value={listing.name}
            onChange={(e) => pickListing(e.target.value)}
          >
            {choices.map((l) => (
              <option key={l.name} value={l.name}>
                {l.title}
              </option>
            ))}
          </select>
        </div>
        {listing.custom && (
          <label className="sim-span sim-check">
            <input
              type="checkbox"
              checked={skipDesign}
              onChange={(e) => setSkipDesign(e.target.checked)}
            />
            Skip the design: approve a stand-in proof at once, with no design run or credits, so the
            order goes on to its print file and Printify.
          </label>
        )}
        {listing.variants.length > 0 ? (
          <>
            <div className="field">
              <label htmlFor="sim-colour">Colour</label>
              <select id="sim-colour" value={colour} onChange={(e) => pickColour(e.target.value)}>
                {colours.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sim-size">Size</label>
              <select id="sim-size" value={size} onChange={(e) => setSize(e.target.value)}>
                {sizes.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor="sim-colour">Colour</label>
              <input
                id="sim-colour"
                className="input"
                value={colour}
                onChange={(e) => setColour(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="sim-size">Size</label>
              <input
                id="sim-size"
                className="input"
                value={size}
                onChange={(e) => setSize(e.target.value)}
              />
            </div>
          </>
        )}
      </fieldset>
      {listing.questions.length > 0 && (
        <fieldset className="card sim-fields">
          <legend>
            Personalisation <span className="sim-muted">· this listing's questions</span>
          </legend>
          {listing.questions.map((question) => (
            <QuestionField
              key={question.id}
              question={question}
              value={answers[question.id] ?? ""}
              photo={question.type === "photo" ? photo : null}
              onAnswer={(value) => setAnswers((now) => ({ ...now, [question.id]: value }))}
              onPhoto={setPhoto}
            />
          ))}
        </fieldset>
      )}
      <fieldset className="card sim-fields">
        <legend>
          Note to seller{" "}
          <span className="sim-muted">· optional, arrives as the checkout message</span>
        </legend>
        <div className="field sim-span">
          <label htmlFor="sim-note">Message</label>
          <textarea id="sim-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </fieldset>
      <div className="sim-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Placing…" : "Place fake order"}
        </button>
        <a className="btn btn-ghost" href="/messages" onClick={onLink("/messages")}>
          Cancel
        </a>
      </div>
    </form>
  );
}

function startedText(listing: Listing, skipDesign: boolean): string {
  if (!listing.custom) return "Printify is waiting for your approval";
  return skipDesign
    ? "a stand-in proof is approved and the print file is being made"
    : "the photo check has started";
}

function QuestionField({
  question,
  value,
  photo,
  onAnswer,
  onPhoto,
}: {
  question: Question;
  value: string;
  photo: File | null;
  onAnswer: (value: string) => void;
  onPhoto: (file: File | null) => void;
}) {
  const id = `sim-q-${question.id}`;
  const label = `${question.label}${question.required ? "" : " (optional)"}`;
  if (question.type === "photo") {
    return (
      <div className="field sim-span">
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          type="file"
          accept=".jpg,.jpeg,.png,.webp"
          onChange={(e) => onPhoto(e.target.files?.[0] ?? null)}
        />
        <span className="sim-muted">
          {photo ? photo.name : "Leave it empty to test the needs-a-photo path."}
        </span>
      </div>
    );
  }
  if (question.type === "choice") {
    return (
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <select id={id} value={value} onChange={(e) => onAnswer(e.target.value)}>
          <option value="">—</option>
          {question.options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        value={value}
        maxLength={question.max_length ?? undefined}
        onChange={(e) => onAnswer(e.target.value)}
      />
    </div>
  );
}
