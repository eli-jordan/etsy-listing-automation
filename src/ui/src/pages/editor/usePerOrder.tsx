import { type ReactNode, useEffect, useState } from "react";
import { styleReferenceUrl } from "../../api/customListings";
import { listSamples, type Sample } from "../../api/samples";
import type { ListingDetail } from "../../types";
import { TurnOffDialog } from "./DesignSource";
import { EMPTY_CUSTOM, keptSetup, type SetupCounts } from "./perOrder";
import type { PerOrderPreview } from "./VariantsTab";

export interface PerOrder {
  pickKind: (kind: ListingDetail["kind"]) => void;
  lockReason: string | null;
  counts: SetupCounts;
  styleReference: string | null;
  styleUrl: string | null;
  openCustomisation: () => void;
  /** The listing's samples while it designs per order, which its mockups print; `null`
   * otherwise and until they load. */
  samples: Sample[] | null;
  /** The Variants tab's `perOrder`, only while the listing designs per order. */
  variants: { perOrder?: PerOrderPreview };
  dialog: ReactNode;
}

/** The listing's samples while it designs per order, fetched again whenever `tab` changes,
 * since the Customisation tab adds and generates them; `null` until they load. */
function useListingSamples(name: string, custom: boolean, tab: string): Sample[] | null {
  const [loaded, setLoaded] = useState<{ name: string; samples: Sample[] } | null>(null);
  useEffect(() => {
    if (!custom || name === "") return;
    let live = true;
    listSamples(name).then(
      (page) => live && setLoaded({ name, samples: page.samples }),
      () => live && setLoaded({ name, samples: [] }),
    );
    return () => {
      live = false;
    };
  }, [name, custom, tab]);
  if (!custom) return null;
  if (name === "") return [];
  return loaded?.name === name ? loaded.samples : null;
}

/**
 * The editor's side of the design switch: switching `kind` (adding the default `custom:`
 * block the first time), the dialog that keeps the setup when designed per order goes off,
 * and the sample the Variants stage previews.
 */
export function usePerOrder({
  detail,
  tab,
  commit,
  openCustomisation,
}: {
  detail: ListingDetail;
  tab: string;
  commit: (patch: Record<string, unknown>) => void;
  openCustomisation: () => void;
}): PerOrder {
  const custom = detail.kind === "custom";
  const samples = useListingSamples(detail.name, custom, tab);
  const [kept, setKept] = useState<string[] | null>(null);
  const ref = detail.custom?.style_reference ?? null;

  function pickKind(next: ListingDetail["kind"]) {
    if (next === "custom") {
      commit(detail.custom == null ? { kind: next, custom: EMPTY_CUSTOM } : { kind: next });
      return;
    }
    const setup = keptSetup(detail.custom, samples?.length ?? 0);
    if (setup.length === 0) commit({ kind: next });
    else setKept(setup);
  }

  return {
    pickKind,
    lockReason: detail.kind_locked ? (detail.kind_lock_reason ?? "") : null,
    counts: { questions: detail.custom?.questions.length ?? 0, samples: samples?.length ?? null },
    styleReference: ref,
    styleUrl: ref !== null && detail.name !== "" ? styleReferenceUrl(detail.name, ref) : null,
    openCustomisation,
    samples,
    variants: custom
      ? {
          perOrder: { samples },
        }
      : {},
    dialog: kept !== null && (
      <TurnOffDialog
        listing={detail.name}
        kept={kept}
        samples={(samples?.length ?? 0) > 0}
        onConfirm={() => {
          setKept(null);
          commit({ kind: "stock" });
        }}
        onCancel={() => setKept(null)}
      />
    ),
  };
}
