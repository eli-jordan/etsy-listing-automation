import { UploadSimpleIcon } from "@phosphor-icons/react/dist/csr/UploadSimple";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { client, dataOf } from "../api/client";
import { createListing, listingDesignPreviewUrl, uploadListingDesign } from "../api/listings";
import { designLibraryQuery, listingsQuery, listingTemplatesQuery } from "../api/queries";
import { PageHead } from "../components/ui/PageHead";
import { queryClient, useData } from "../shell/query";
import { pretty } from "./names";

/** A new listing starts from artwork: pick or drop a design, and a template fills in the rest. */
export function StartListing() {
  const navigate = useNavigate();
  const file = useRef<HTMLInputElement>(null);
  const library = useData(designLibraryQuery).data ?? [];
  const listings = useData(listingsQuery).data;
  const templates = useData(listingTemplatesQuery).data ?? [];
  const [template, setTemplate] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [making, setMaking] = useState<string | null>(null);
  const [failed, setFailed] = useState("");
  const chosen = template ?? templates[0]?.name ?? null;
  const used = new Set((listings ?? []).flatMap((l) => [l.name, l.design]));
  const fresh = listings ? library.filter((d) => !used.has(d.name)) : [];

  async function start(design: string) {
    if (!chosen) return;
    setMaking(design);
    setFailed("");
    try {
      const t = await dataOf(
        client.GET("/api/listing-templates/{name}", { params: { path: { name: chosen } } }),
      );
      const name = design
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      await createListing({
        name,
        document: {
          brief: "",
          garment_profile: t.garment_profile,
          colors: t.colors,
          design: { default: `designs/${design}.png` },
          prices: t.prices,
          pricing_plan: t.pricing_plan,
          price_overrides: t.price_overrides,
          etsy: t.etsy,
          media: t.media,
        },
      } as Parameters<typeof createListing>[0]);
      void queryClient.invalidateQueries({ queryKey: listingsQuery.queryKey });
      void navigate(`/listings/${encodeURIComponent(name)}`, { viewTransition: true });
    } catch (e) {
      setFailed(e instanceof Error ? e.message : "That didn't work.");
      setMaking(null);
    }
  }
  const upload = async (picked: File | undefined) => {
    if (picked) await start((await uploadListingDesign(picked)).name);
  };
  return (
    <div className="px-start">
      <PageHead title="New listing" crumbs={[{ label: "Listings", to: "/listings" }]} />
      <button
        type="button"
        className={over ? "px-drop is-over" : "px-drop"}
        onClick={() => file.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => (e.preventDefault(), setOver(false), void upload(e.dataTransfer.files[0]))}
      >
        <UploadSimpleIcon weight="bold" />
        <b>Drop a design here</b>
        <span>or click to choose a PNG</span>
      </button>
      <input
        ref={file}
        type="file"
        accept="image/png"
        hidden
        aria-label="Design file"
        onChange={(e) => void upload(e.target.files?.[0])}
      />
      <div className="px-start__using">
        <span>Set up like</span>
        {templates.map((t) => (
          <button
            key={t.name}
            type="button"
            className={t.name === chosen ? "chip is-on" : "chip"}
            aria-pressed={t.name === chosen}
            onClick={() => setTemplate(t.name)}
          >
            {t.name}
            <small>
              {t.garment} · {t.pricing_plan_name?.replace(/-/g, " ")}
            </small>
          </button>
        ))}
      </div>
      {failed && <p role="alert">{failed}</p>}
      <h2>
        Designs without a listing <span>{fresh.length}</span>
      </h2>
      <div className="px-grid px-grid--art">
        {fresh.slice(0, 24).map((d) => (
          <button
            key={d.name}
            type="button"
            className="px-art"
            disabled={making !== null}
            onClick={() => void start(d.name)}
          >
            <span className="px-art__cloth">
              <img src={listingDesignPreviewUrl(d.name)} alt="" loading="lazy" />
              {making === d.name && <em>Setting up…</em>}
            </span>
            <b>{pretty(d.name)}</b>
          </button>
        ))}
      </div>
    </div>
  );
}
