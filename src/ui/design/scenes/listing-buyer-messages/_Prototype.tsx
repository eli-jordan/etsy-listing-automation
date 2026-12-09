import { useState } from "react";
import { EditableName } from "../../../src/components/EditableName";
import { EditorHead } from "../../../src/pages/ListingEditorPage";
import { CustomSummary, DesignSource } from "../../../src/pages/editor/DesignSource";
import { SaveMeta } from "../../../src/pages/editor/saveMeta";
import { useIsPhone } from "../../../src/phone/usePhone";
import type { ListingDetail } from "../../../src/types";
import { BuyerMessagesTab } from "../../../src/pages/editor/buyerMessages/BuyerMessagesTab";
import {
  LISTING,
  QUESTION_COUNT,
  SAMPLES,
  SOURCES,
  STYLE_REFERENCE,
  STYLE_REFERENCE_FILE,
} from "./_fixtures";

type Tab = "variants" | "pricing" | "images" | "details" | "customisation" | "messages";

const TABS: { id: Tab; label: string; phone?: string }[] = [
  { id: "variants", label: "Variants" },
  { id: "pricing", label: "Pricing" },
  { id: "images", label: "Listing Images", phone: "Images" },
  { id: "details", label: "Listing Details", phone: "Details" },
  { id: "customisation", label: "Customisation" },
  { id: "messages", label: "Buyer messages", phone: "Messages" },
];

const SAVED_AT = Date.now() - 2 * 60 * 1000;

/** `custom.messages` as the fixtures choose: the shop default is left unnamed. */
const NAMED = Object.fromEntries(
  Object.entries(SOURCES).flatMap(([kind, source]) => {
    if (source.kind === "listing") return [[kind, { text: source.text }]];
    return source.ref === `common-copy/buyer-message-${kind}.md` ? [] : [[kind, { ref: source.ref }]];
  }),
);

/** The custom listing's editor as ListingEditorShell lays it out (the real head and design
 * strip), with the app's Buyer messages tab after Customisation over a fake API
 * (`_fakeApi.ts`). Only that tab is drawn; the others say so. */
export function ListingPrototype({ tab: startTab = "messages" }: { tab?: Tab }) {
  const [tab, setTab] = useState<Tab>(startTab);
  const isPhone = useIsPhone();
  const [detail, setDetail] = useState(
    () =>
      ({
        name: LISTING,
        kind: "custom",
        status: "draft",
        etsy_listing_id: null,
        printify_product_id: null,
        issues: [],
        colors: ["natural", "black", "ivory"],
        custom: {
          brief: "",
          style_reference: null,
          questions: [],
          proofs: [],
          proof_mockup: null,
          messages: NAMED,
        },
      }) as unknown as ListingDetail,
  );
  return (
    <div className="editor">
      <EditorHead
        detail={detail}
        onBack={() => {}}
        flush={async () => ({ written: true }) as never}
        title={<EditableName value={LISTING} onCommit={() => {}} />}
        meta={<SaveMeta save={{ kind: "saved", savedAt: SAVED_AT }} name={LISTING} />}
      />
      <DesignSource kind="custom" lockReason={null} onPick={() => {}}>
        <CustomSummary
          styleReference={`./${STYLE_REFERENCE_FILE}`}
          styleUrl={STYLE_REFERENCE}
          counts={{ questions: QUESTION_COUNT, samples: SAMPLES.length }}
          onOpen={() => setTab("customisation")}
        />
      </DesignSource>
      <div className="tabs seg" role="tablist" aria-label="Listing">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? "seg-opt seg-opt--on" : "seg-opt"}
            onClick={() => setTab(t.id)}
          >
            {isPhone && t.phone ? t.phone : t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === "messages" ? (
          <BuyerMessagesTab
            detail={detail}
            onUpdate={(patch) => setDetail((d) => ({ ...d, ...patch }))}
            onFlush={() => {}}
          />
        ) : (
          <div className="image-placeholder lbm-elsewhere">
            <span>
              {TABS.find((t) => t.id === tab)!.label} is as it is today. This mockup draws the Buyer messages tab.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
