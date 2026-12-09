import { type Mock, vi } from "vitest";
import type {
  BackupSnapshots,
  BackupStatus,
  BackupWarning,
  DestinationStatus,
  HistoryEntry,
  RepairResult,
} from "../api/backup";
import { type FakeApi, fakeApi, refusal } from "./api";

/**
 * `GET /api/backup` answers, shaped as `core/application/backup_overview.py`
 * builds them. Each builder takes overrides for what a test cares about.
 */

export const BACKUP_REPOSITORY = "D:/backups/studio";
export const BACKUP_ICLOUD = "C:/Users/me/iCloudDrive/studio-backups";

const HOUR = 3_600_000;
/** An ISO time `offsetHours` from now. */
export const hoursFromNow = (offsetHours: number) =>
  new Date(Date.now() + offsetHours * HOUR).toISOString();

/** Backups switched off: the one warning the server sends, kept off the banner. */
export function backupsOff(over: Partial<BackupStatus> = {}): BackupStatus {
  return {
    enabled: false,
    destinations: [],
    password_min_length: 12,
    warnings: [{ kind: "off", message: "Backups are off.", banner: false }],
    ...over,
  };
}

/** A healthy set-up backup: last run two hours ago, one iCloud destination. */
export function backupsOn(over: Partial<BackupStatus> = {}): BackupStatus {
  return {
    enabled: true,
    interval_hours: 12,
    last_success: hoursFromNow(-2),
    next_due: hoursFromNow(10),
    repository: { path: BACKUP_REPOSITORY, missing: false, snapshots: 5, password_stored: true },
    destinations: [backupDestination()],
    warnings: [],
    password_min_length: 12,
    ...over,
  };
}

export function backupDestination(over: Partial<DestinationStatus> = {}): DestinationStatus {
  return {
    path: BACKUP_ICLOUD,
    name: "iCloud Drive",
    icloud: true,
    last_copy: hoursFromNow(-2),
    behind: false,
    changed: [],
    unexpected: [],
    ...over,
  };
}

/** A warning as the server words it, shown beyond the Backup page. */
export function backupWarning(
  kind: BackupWarning["kind"],
  over: Partial<BackupWarning> = {},
): BackupWarning {
  return { kind, message: MESSAGES[kind], banner: kind !== "off", ...over };
}

const MESSAGES: Record<BackupWarning["kind"], string> = {
  off: "Backups are off.",
  repository_missing: `Backup repository not found at ${BACKUP_REPOSITORY}. Backups have stopped.`,
  stale: "The last backup is more than a day old.",
  failed: "The last backup failed: disk full",
  behind: `${BACKUP_ICLOUD} is more than a day behind the backups.`,
  changed: `Something else changed files in ${BACKUP_ICLOUD}.`,
};

/** The repository folder is gone: the server sends only that warning. */
export function backupsMissing(passwordStored = true): BackupStatus {
  return backupsOn({
    last_success: null,
    next_due: null,
    repository: {
      path: BACKUP_REPOSITORY,
      missing: true,
      snapshots: 0,
      password_stored: passwordStored,
    },
    destinations: [],
    warnings: [backupWarning("repository_missing")],
  });
}

type Answer<T> = Promise<T | Response>;

export interface FakeBackup {
  /** `GET /api/backup`. */
  getBackupStatus: Mock<() => Answer<BackupStatus>>;
  /** `GET /api/backup/history`: its `runs`, none unless a test gives some. */
  getBackupHistory: Mock<() => Answer<HistoryEntry[]>>;
  /** `POST /api/backup/run`: **Back up now**. */
  runBackup: Mock<() => Answer<BackupStatus>>;
  /** `POST /api/backup/repair`. */
  repairDestination: Mock<(destination: string) => Answer<RepairResult>>;
  /** `GET /api/backup/snapshots`. */
  getBackupSnapshots: Mock<() => Answer<BackupSnapshots>>;
  /** `POST /api/backup/restore/stop`. */
  stopRestore: Mock<() => Answer<BackupStatus>>;
}

let made: { server: FakeApi; backup: FakeBackup } | null = null;

/**
 * A stand-in for the backup routes on the test's fake server, each answered by a handle a test
 * changes or reads; a 404 unless a test says otherwise. One per test: every call in a test
 * answers with the same handles.
 */
export function fakeBackup(): FakeBackup {
  const server = fakeApi();
  if (made?.server === server) return made.backup;
  const gone = async () => refusal(404, "no backup answer given");
  const backup: FakeBackup = {
    getBackupStatus: vi.fn(gone),
    getBackupHistory: vi.fn(async () => []),
    runBackup: vi.fn(gone),
    repairDestination: vi.fn(gone),
    getBackupSnapshots: vi.fn(gone),
    stopRestore: vi.fn(gone),
  };
  server
    .on("GET", "/api/backup", () => backup.getBackupStatus())
    .on("GET", "/api/backup/history", async () => {
      const runs = await backup.getBackupHistory();
      return runs instanceof Response ? runs : { runs };
    })
    .on("POST", "/api/backup/run", () => backup.runBackup())
    .on("POST", "/api/backup/repair", ({ body }) =>
      backup.repairDestination((body as { destination: string }).destination),
    )
    .on("GET", "/api/backup/snapshots", () => backup.getBackupSnapshots())
    .on("POST", "/api/backup/restore/stop", () => backup.stopRestore());
  made = { server, backup };
  return backup;
}
