import type { ReactNode } from "react";
import { EditableName } from "../../../src/components/EditableName";
import { EditorHead } from "../../../src/pages/ListingEditorPage";
import { IssuesBanner } from "../../../src/pages/editor/IssuesBanner";
import { metaFor } from "../../../src/pages/editor/saveMeta";
import type { Issue, IssueTab, ListingDetail } from "../../../src/types";
import "../../screens/multiArtwork/multiArtwork.css";
import "./_cdt.css";

const TABS: { id: IssueTab; label: string }[] = [
  { id: "variants", label: "Variants" },
  { id: "pricing", label: "Pricing" },
  { id: "images", label: "Listing Images" },
  { id: "details", label: "Listing Details" },
  { id: "customisation", label: "Customisation" },
];

const SAVED_AT = Date.now() - 2 * 60 * 1000;

/**
 * The listing editor as `ListingEditorShell` lays it out: the real head, issues banner and
 * tab strip, with the part under the head (`top`) and the tab body passed in, which is
 * where the three variations differ. `custom` is the listing's kind: it puts the Custom
 * tag in the head and the Customisation tab on the strip, as the app does today.
 */
export function EditorFrame({
  name,
  custom,
  issues = [],
  top,
  tab = "variants",
  tabs = true,
  freshTab = false,
  children,
  overlay,
}: {
  name: string;
  custom: boolean;
  issues?: Issue[];
  top?: ReactNode;
  tab?: IssueTab;
  /** False hides the strip and the tab body (variation 3, before the kind is chosen). */
  tabs?: boolean;
  /** Marks the Customisation tab as just added. */
  freshTab?: boolean;
  children?: ReactNode;
  overlay?: ReactNode;
}) {
  const detail = {
    name,
    kind: custom ? "custom" : "stock",
    status: "draft",
    etsy_listing_id: null,
    printify_product_id: null,
    issues,
  } as unknown as ListingDetail;
  const shown = TABS.filter((t) => custom || t.id !== "customisation");

  return (
    <div className="editor">
      <EditorHead
        detail={detail}
        onBack={() => {}}
        flush={async () => ({ written: true }) as never}
        title={<EditableName value={name} onCommit={() => {}} />}
        meta={metaFor(name === "" ? { kind: "unnamed" } : { kind: "saved", savedAt: SAVED_AT }, name)}
      />

      <IssuesBanner issues={issues} activeTab={tab} onJumpTo={() => {}} />

      {top}

      {tabs && (
        <>
          <div className="tabs seg">
            {shown.map((t) => {
              const count = issues.filter((i) => i.tab === t.id && i.severity !== "info").length;
              const fresh = freshTab && t.id === "customisation";
              return (
                <div
                  key={t.id}
                  className={[
                    "seg-opt",
                    tab === t.id ? "seg-opt--on" : "",
                    fresh ? "cdt-tab--fresh" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  {t.label}
                  {count > 0 && <span className="tab-badge tab-badge--warn">{count}</span>}
                </div>
              );
            })}
          </div>
          {children}
        </>
      )}

      {overlay}
    </div>
  );
}
