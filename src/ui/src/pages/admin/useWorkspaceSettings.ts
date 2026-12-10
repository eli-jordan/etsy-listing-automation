import { useCallback } from "react";
import {
  type BackupSetUp,
  type ConnectRepository,
  connectRepository,
  createRepository,
  type NewRepository,
  type SetUpOutcome,
  setUpBackup,
} from "../../api/backup";
import { getSettings, saveSettings, type SettingsChanges } from "../../api/workspaceSettings";
import { type SettingsFile, useSettingsFile } from "../../hooks/useSettingsFile";

const SETTINGS_FILE = {
  key: ["admin-settings"],
  // Resolved at call time, so a reload reads whatever `getSettings` is then.
  load: () => getSettings(),
  send: (revision: string, changes: SettingsChanges) =>
    saveSettings(revision, changes).then((outcome) =>
      outcome.kind === "saved" ? { kind: "saved" as const, file: outcome.settings } : outcome,
    ),
  readFailed: "Could not read settings.yaml",
  saveFailed: "Could not save settings.yaml",
} satisfies SettingsFile<Awaited<ReturnType<typeof getSettings>>, SettingsChanges>;

export type RepositoryAction =
  | { kind: "create"; body: Omit<NewRepository, "revision"> }
  | { kind: "connect"; body: Omit<ConnectRepository, "revision"> };

export function useWorkspaceSettings() {
  const file = useSettingsFile(SETTINGS_FILE);
  const { save, writeOutside, reload } = file;

  const confirmSave = useCallback(
    (changes: SettingsChanges) => save(changes, { retain: false }),
    [save],
  );
  const outsideQueue = useCallback(
    (send: (revision: string) => Promise<SetUpOutcome>) =>
      writeOutside(async (revision) => {
        const outcome = await send(revision);
        if (outcome.kind === "started") await reload();
        return outcome;
      }),
    [writeOutside, reload],
  );
  const setUp = useCallback(
    (answers: Omit<BackupSetUp, "revision">) =>
      outsideQueue((revision) => setUpBackup({ ...answers, revision })),
    [outsideQueue],
  );
  const replaceRepository = useCallback(
    (action: RepositoryAction) =>
      outsideQueue((revision) =>
        action.kind === "create"
          ? createRepository({ ...action.body, revision })
          : connectRepository({ ...action.body, revision }),
      ),
    [outsideQueue],
  );

  return {
    ...file,
    settings: file.file,
    fieldErrors: file.fieldErrors as Record<string, string>,
    save: file.queueSave,
    setUp,
    replaceRepository,
    confirmSave,
  };
}
