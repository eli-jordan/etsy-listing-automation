import { useState } from "react";
import { type RestoreStatus, startRestore } from "../../../api/backup";
import { client, dataOf } from "../../../api/client";
import type { BackupsOn } from "../../../shell/backupAttention";
import { useData } from "../../../shell/query";
import type { SubmitFailure } from "./backupText";
import { errorMessage } from "../../../errors";

export type RestoreFlow = ReturnType<typeof useRestore>;

/** The restore flow on Status and history (interactions, *Restore*). */
export function useRestore(view: BackupsOn, refresh: () => Promise<unknown>) {
  const [picking, setPicking] = useState<{ snapshot: string | undefined } | null>(null);
  // Each Restore… reads the backups afresh; a failed read is reported until the next.
  const [picks, setPicks] = useState(0);
  const snapshots = useData({
    queryKey: ["backup-snapshots", picks],
    queryFn: () => dataOf(client.GET("/api/backup/snapshots")),
    enabled: picks > 0 && picking !== null,
    gcTime: 0,
  });
  const choices = snapshots.data ?? null;
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dismissedStartedAt, setDismissedStartedAt] = useState<string | null>(null);
  const latest = view.status.restore ?? null;
  const restore = latest && latest.started_at !== dismissedStartedAt ? latest : null;

  return {
    restore,
    dialogOpen,
    error:
      error ?? (snapshots.error && errorMessage(snapshots.error, "Could not read the backups")),
    busy: view.restoring,
    picking: picking && choices ? { ...picking, choices } : null,
    begin(snapshot?: string) {
      setPicks((n) => n + 1);
      setError(null);
      setPicking({ snapshot });
    },
    cancel: () => setPicking(null),
    async start(snapshot: string, target: string): Promise<SubmitFailure> {
      const answer = await startRestore(snapshot, target).catch(
        (e: unknown) =>
          ({ kind: "refused", message: errorMessage(e, "Could not reach the server") }) as const,
      );
      if (answer.kind !== "started") return answer.message;
      setDismissedStartedAt(latest?.started_at ?? null); // the last restore's note gives way
      setPicking(null);
      setDialogOpen(true);
      await refresh();
      return null;
    },
    stop() {
      setDialogOpen(false);
      dataOf(client.POST("/api/backup/restore/stop")).then(refresh, (e: unknown) =>
        setError(errorMessage(e, "Could not stop the restore")),
      );
    },
    show: () => setDialogOpen(true),
    hide: () => setDialogOpen(false),
    dismiss(ended: RestoreStatus) {
      setDialogOpen(false);
      setDismissedStartedAt(ended.started_at);
    },
  };
}
