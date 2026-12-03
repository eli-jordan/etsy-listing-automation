# Admin: backup

Backup sets up an encrypted restic backup of the workspace to a folder the seller picks, backs up on a schedule, shows the history, and restores a snapshot. When a backup fails, the app shows a banner on every page.

## Sub-features

- `backup-setup` names the storage folder and password, then creates the repository and backs up at once.
- `backup-status` shows the last backup and the history.
- `backup-restore` restores a snapshot through a dialog.
- `backup-settings` changes the backup settings after setup.

## How to get to it (user POV)

- Choose `Admin`, then `Backup` under `Settings settings.yaml` (`/admin?section=backup`).
- Choose `Open Backup` in the `Backups need attention.` banner.

## Driving it with verify.py

Preconditions:

- A fresh launch: no `backup:` block. Backups run on in-memory restic, under the run's own home.

- **Off.** Run `verify.py browser goto "/admin?section=backup"`. Heading `Backups are off`.
- **Set up.** Choose `Set up backups`. Fill `Backup storage folder` with a folder inside the run (`<runs>/<run>/home/backup-repo`), `Password` (exact) and `Repeat password` with a 12-character password, tick the checkbox and choose `Create and back up now`.
- **Status.** Link `Status and history` is current. Region `Backup history` row 1 contains `Backed up`, and heading `Backed up a moment ago` shows. `settings.yaml` gains a `backup:` block.
- **Restore.** Choose `Restore…`. A dialog opens; `Cancel` closes it.
- **Settings.** Choose link `Setup`. Heading `Backup settings`.
- **Proof.** Screenshot each state and read back `settings.yaml`.

## Gotchas

- Snapshots live in memory (`InMemoryRestic`) and vanish at cleanup. A real restic repository is `verified-unreachable` (prerequisite: the pinned restic binary; without it, setup would download restic from GitHub, which the run blocks by pointing `ETSY_LISTINGS_RESTIC_BINARY` at a missing file).
- Never point the storage folder at a real location; keep it inside the run folder.
- The banner and nav dot need a failed backup, which in-memory restic does not produce on its own.
