// SPIKE, throwaway. The listings list and the listing editor (pages/ListingEditorPage.tsx), with a
// working Images tab (pages/editor/ImagesTab.tsx: MediaLocator, PreviewPane, MediaReel).
import { useState } from "react";
import { get, useSaveState, useStore } from "../app/store.js";
import { useThumb } from "../app/thumbs.js";
import { elementsOf, imageIssues, imageTitle, listingIssues, plural, sceneOf } from "./data.js";
import { Ico, WarnIcon } from "./icons.jsx";
import { go, imagePath, listingPath } from "./router.js";

export function PageHead({ crumbs = [], title, badges, meta, actions }) {
  return (
    <div className="rs-page-head">
      {crumbs.map((c) => (
        <span key={c.label} className="rs-crumbs">
          <button type="button" className="rs-page-head__crumb" onClick={() => go(c.to)}>
            {c.label}
          </button>
          <span className="rs-page-head__sep">/</span>
        </span>
      ))}
      <h1 className="rs-page-head__title">{title}</h1>
      {badges}
      {meta && <span className="rs-page-head__meta">{meta}</span>}
      {actions && <div className="rs-page-head__actions">{actions}</div>}
    </div>
  );
}

// ---- #/listings ---------------------------------------------------------------------------------

export function ListingsPage() {
  const listings = useStore((s) => s.listings);
  useStore((s) => s.doc);
  const s = get();
  return (
    <>
      <PageHead title="Listings" meta={plural(listings.length, "listing")} />
      <table className="rs-listings">
        <thead>
          <tr>
            <th />
            <th>Name</th>
            <th>Title</th>
            <th>Section</th>
            <th>Gallery</th>
            <th>Issues</th>
          </tr>
        </thead>
        <tbody>
          {listings.map((l) => {
            const issues = listingIssues(s, l).length;
            return (
              <tr key={l.name} className="rs-listing-row" onClick={() => go(listingPath(l.name))}>
                <td className="rs-listing-row__thumb">
                  <img src={l.images[0]?.src} alt="" />
                </td>
                <td>
                  <button type="button" className="rs-listing-row__link" onClick={() => go(listingPath(l.name))}>
                    {l.name}
                  </button>{" "}
                  {l.kind === "custom" && <span className="rs-tag rs-tag-accent">Custom</span>}
                </td>
                <td className="rs-listing-row__title">{l.title}</td>
                <td>{l.section || <span className="rs-faint">None</span>}</td>
                <td>{plural(l.images.length, "image")}</td>
                <td>
                  {issues > 0 ? (
                    <span className="rs-inline-warn">
                      <WarnIcon size={13} /> {issues}
                    </span>
                  ) : (
                    <span className="rs-faint">None</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

// ---- #/listings/<name>/<tab> ----------------------------------------------------------------------

const TABS = [
  ["variants", "Variants"],
  ["pricing", "Pricing"],
  ["images", "Images"],
  ["details", "Details"],
];

export function ListingPage({ name, tab }) {
  const listing = useStore((s) => s.listings.find((l) => l.name === name));
  useStore((s) => s.doc);
  if (!listing) return <PageHead crumbs={[{ label: "Listings", to: "/listings" }]} title={`No listing "${name}"`} />;
  const issues = listingIssues(get(), listing);
  return (
    <div className="rs-editor-page">
      <PageHead
        crumbs={[{ label: "Listings", to: "/listings" }]}
        title={listing.name}
        badges={
          <>
            {listing.kind === "custom" && <span className="rs-tag rs-tag-accent">Custom</span>}
            <span className="rs-tag rs-tag-draft">Draft</span>
          </>
        }
        meta={<SavedChip />}
        actions={
          <span title={issues.length ? "Fix the listing issues first" : undefined}>
            <button type="button" className="rs-btn rs-btn-primary" disabled={issues.length > 0}>
              Deploy changes &rarr;
            </button>
          </span>
        }
      />
      <ListingIssues issues={issues} tab={tab} listing={listing} />
      <div className="rs-line-tabs" role="tablist" aria-label="Listing">
        {TABS.map(([id, label]) => {
          const count = id === "images" ? issues.length : 0;
          return (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className="rs-line-tab" onClick={() => go(listingPath(listing.name, id))}>
              {label}
              {count > 0 && <span className="rs-tab-badge">{count}</span>}
            </button>
          );
        })}
      </div>
      {tab === "images" ? <ImagesTab listing={listing} /> : <StubTab tab={tab} />}
    </div>
  );
}

/** The editor head's save state: a tick once the auto-save has landed. */
export function SavedChip() {
  const save = useSaveState();
  return save.kind === "saving" ? (
    <span className="rs-save rs-save--saving" role="status">
      <span className="rs-spinner" /> Saving…
    </span>
  ) : (
    <span className="rs-save" role="status">
      <Ico name="check" size={14} /> Saved
    </span>
  );
}

function StubTab({ tab }) {
  const what = { variants: "colours and sizes", pricing: "prices", details: "title, tags and description" }[tab] ?? tab;
  return (
    <div className="rs-stub">
      <Ico name="info" size={18} />
      <span>
        The real {tab[0].toUpperCase() + tab.slice(1)} tab ({what}) isn&apos;t part of this mockup. Open <b>Images</b>.
      </span>
    </div>
  );
}

/** The real IssuesBanner: every image's missing value or error blocks deploying. */
function ListingIssues({ issues, tab, listing }) {
  if (!issues.length) return null;
  return (
    <div className="rs-issues" role="alert">
      <div className="rs-issues__top">
        <span className="rs-issues__summary">{plural(issues.length, "to fix before deploying", "to fix before deploying")}</span>
        <span className="rs-issues__when">Checked against this listing&rsquo;s own configuration</span>
      </div>
      {issues.map((issue, i) => (
        <div key={`${issue.image.key}-${issue.message}-${i}`} className="rs-issue">
          <span className="rs-issue__icon">
            <WarnIcon />
          </span>
          <span className="rs-issue__text">
            <span className="rs-issue__message">{issue.message}</span>
            <span className="rs-issue__where">
              Images · image {issue.index + 1}, {imageTitle(issue.image)}
              <span className="rs-issue__pill">Prevents deploying</span>
            </span>
          </span>
          <button type="button" className="rs-btn-link rs-issue__fix" aria-label={`Fix: ${issue.message}`} onClick={() => go(imagePath(listing.name, issue.image.entryId))}>
            {tab === "images" ? "Edit image" : "Fix"} &rarr;
          </button>
        </div>
      ))}
    </div>
  );
}

// ---- the Images tab ------------------------------------------------------------------------------

function ImagesTab({ listing }) {
  const [selected, setSelected] = useState(0);
  const image = listing.images[Math.min(selected, listing.images.length - 1)];
  const edit = (img) => go(imagePath(listing.name, img.entryId));
  return (
    <div className="rs-images-tab">
      <Locator listing={listing} />
      <div className="rs-images-right">
        <PreviewPane image={image} onEdit={() => edit(image)} />
        <div className="rs-reel">
          <div className="rs-reel__head">
            <span className="rs-eyebrow">Listing gallery</span>
            <span className="rs-reel__count">{listing.images.length} of 20 images</span>
            <span className="rs-reel__count">0 of 1 videos</span>
            <span className="rs-reel__hint">Drag a tile to change the order Etsy shows them in</span>
          </div>
          <div className="rs-reel__track">
            {listing.images.map((img, i) => (
              <ReelTile key={img.key} image={img} index={i} selected={img === image} onFocus={() => setSelected(i)} onEdit={() => edit(img)} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** A simplified MediaLocator: the mockup templates the gallery could add, inert here. */
function Locator({ listing }) {
  return (
    <div className="rs-locator">
      <div className="rs-locator__head">
        <span className="rs-eyebrow">Add to gallery</span>
        <span className="rs-faint rs-xs">Mockup templates</span>
      </div>
      <div className="rs-locator__search">Search mockup templates…</div>
      <ul className="rs-locator__list">
        {listing.images.map((img) => (
          <li key={img.key} className="rs-loc-tmpl">
            <img src={img.src} alt="" />
            <span>
              <b>{img.mockup}</b>
              <span className="rs-faint rs-xs">cc1717 · in gallery</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="rs-faint rs-xs">Simplified for the mockup: adding and removing media is out of scope.</p>
    </div>
  );
}

/** A picture of the image with its overlays, from the shared thumbnail renderer. */
function useImageThumb(key, px) {
  useStore((s) => s.doc);
  useStore((s) => s.listings);
  const s = get();
  const scene = sceneOf(s, key);
  const url = useThumb(scene, px);
  return scene ? url : null;
}

function PreviewPane({ image, onEdit }) {
  const rendered = useImageThumb(image.key, 1024);
  const issues = imageIssues(get(), image.key);
  const count = elementsOf(get(), image.key).length;
  return (
    <div className="rs-preview-pane">
      <div className="rs-preview-stage">
        <img src={rendered ?? image.src} alt={imageTitle(image)} />
      </div>
      <div className="rs-preview-foot">
        <span className="rs-preview-meta">
          <span className="rs-preview-meta__title">{imageTitle(image)}</span>
          <span className="rs-mono">mockup-templates/{image.template}/ · {count ? plural(count, "layer") : "no layers"}</span>
          {issues.length > 0 && <span className="rs-preview-meta__note">{issues[0].message}</span>}
        </span>
        <span className="rs-preview-actions">
          <button type="button" className="rs-btn rs-btn-secondary" onClick={onEdit}>
            <Ico name="pencil" size={15} /> Edit image
          </button>
        </span>
      </div>
    </div>
  );
}

function ReelTile({ image, index, selected, onFocus, onEdit }) {
  const thumb = useImageThumb(image.key, 208);
  const s = get();
  const count = elementsOf(s, image.key).length;
  const issues = imageIssues(s, image.key);
  return (
    <div className={`rs-rtile ${selected ? "rs-rtile--selected" : ""}`}>
      <div className="rs-rtile__face" onClick={onFocus}>
        <img src={thumb ?? image.src} alt={imageTitle(image)} draggable={false} />
        <span className="rs-rtile__pos">{index + 1}</span>
        <span className="rs-rtile__badges">
          {count > 0 && (
            <span className="rs-rtile__layers" title={`${plural(count, "layer")} over the mockup`}>
              <Ico name="layers" size={11} strokeWidth={2.2} />
              {count}
            </span>
          )}
          {issues.length > 0 && (
            <span className="rs-rtile__warn" title={issues.map((x) => x.message).join("\n")} aria-label={plural(issues.length, "issue")}>
              <WarnIcon size={13} />
            </span>
          )}
        </span>
        <button
          type="button"
          className="rs-rtile__edit"
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
        >
          <Ico name="pencil" size={13} /> Edit
        </button>
        {index === 0 && <span className="rs-rtile__first">Etsy thumbnail</span>}
      </div>
      <span className="rs-rtile__label">{imageTitle(image)}</span>
    </div>
  );
}
