import { client, dataOf } from "./client";
import { orRefusal, type Refusal } from "./refusal";
import type { components } from "./schema";

export type BackupStatus = components["schemas"]["BackupOverview"];
export type BackupWarning = components["schemas"]["BackupWarning"];
export type DestinationStatus = components["schemas"]["DestinationOverview"];
export type RunningBackup = components["schemas"]["RunningBackup"];
export type HistoryEntry = components["schemas"]["HistoryEntry"];
export type BackupSetUp = components["schemas"]["BackupSetUpRequest"];
export type RepairResult = components["schemas"]["BackupRepairResponse"];
export type BackupSettings = components["schemas"]["BackupSettings"];
export type RetentionSettings = components["schemas"]["RetentionSettings"];
export type IntervalHours = BackupSetUp["interval_hours"];

export type BackupConnected = components["schemas"]["BackupConnected"];

/** `connected`: set-up found a backup already at the destination and connected it. */
export type SetUpOutcome =
  { kind: "started"; status: BackupStatus; connected?: BackupConnected | null } | Refusal;

export type NewRepository = components["schemas"]["BackupNewRepositoryRequest"];
export type ConnectRepository = components["schemas"]["BackupConnectRequest"];
export type RestoreStatus = components["schemas"]["RestoreStatus"];
export type BackupSnapshot = components["schemas"]["BackupSnapshot"];
export type BackupSnapshots = components["schemas"]["BackupSnapshotsResponse"];

const started = <Status extends BackupStatus>(call: Promise<{ data?: Status }>) =>
  orRefusal(dataOf(call).then((status) => ({ kind: "started", status }) as const));

export async function setUpBackup(answers: BackupSetUp): Promise<SetUpOutcome> {
  const result = await started(client.POST("/api/backup/setup", { body: answers }));
  if (result.kind !== "started") return result;
  return { ...result, connected: result.status.connected ?? null };
}

export function createRepository(body: NewRepository): Promise<SetUpOutcome> {
  return started(client.POST("/api/backup/repository", { body }));
}

export function connectRepository(body: ConnectRepository): Promise<SetUpOutcome> {
  return started(client.POST("/api/backup/connect", { body }));
}

export function startRestore(snapshot: string, target: string): Promise<SetUpOutcome> {
  return started(client.POST("/api/backup/restore", { body: { snapshot, target } }));
}
