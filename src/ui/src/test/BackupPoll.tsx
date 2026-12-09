import { useBackupStatus } from "../shell/backupStatus";

/** The shell's poll of the backup status, which the Admin page reads. */
export function BackupPoll() {
  useBackupStatus({ polls: true });
  return null;
}
