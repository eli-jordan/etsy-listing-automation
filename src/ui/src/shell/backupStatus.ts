import { useMemo } from "react";
import type { BackupStatus } from "../api/backup";
import { client, dataOf } from "../api/client";
import { errorMessage } from "../errors";
import { type BackupView, backupView } from "./backupAttention";
import { becameVisible, queryClient, useData } from "./query";

export const FAST_POLL_MS = 2000;
export const SLOW_POLL_MS = 30000;

const queryKey = ["backup-status"];

export interface BackupStatusSource {
  view: BackupView;
  /** Lets a render say "2 hrs ago" without reading the clock. */
  readAt: number;
  /** Reads the status again, answering with the one the page now draws: never one a newer
   * read has replaced, and the one it keeps when the read fails. */
  refresh: () => Promise<BackupStatus | null>;
}

function refresh(): Promise<BackupStatus | null> {
  return queryClient
    .refetchQueries({ queryKey, exact: true })
    .then(() => queryClient.getQueryData<BackupStatus>(queryKey) ?? null);
}

function busy(status: BackupStatus | undefined): boolean {
  return Boolean(status?.running || status?.restore?.outcome === "running");
}

/**
 * The workspace's backup status. The shell `polls` it, every 2 s while a backup or restore
 * runs and every 30 s otherwise, and not while the tab is hidden; it reads again as soon as the
 * tab shows again. Everyone else reads what the shell's poll last read.
 */
export function useBackupStatus({ polls = false } = {}): BackupStatusSource {
  const read = useData<BackupStatus>({
    queryKey,
    queryFn: () => dataOf(client.GET("/api/backup")),
    refetchOnMount: polls,
    refetchInterval: polls && ((query) => (busy(query.state.data) ? FAST_POLL_MS : SLOW_POLL_MS)),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: polls && becameVisible,
  });
  const failure = read.error ? errorMessage(read.error, "Could not read the backup status") : null;
  const view = useMemo(() => backupView(read.data ?? null, failure), [read.data, failure]);
  return { view, readAt: read.dataUpdatedAt, refresh };
}
