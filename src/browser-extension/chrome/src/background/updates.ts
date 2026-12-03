// The extension reloads itself to the build the app reports (extension-updates.md, *The
// extension reloads itself*). The app reads it from the built folder, so a failed build
// leaves both on the old one; the guard below covers the other way a reload could loop: the
// app pointing at a folder Chrome didn't load.
import type { AppClient } from "../api";
import type { Store } from "./store";

const RETRY_MS = 10 * 60_000;

export interface UpdateDeps {
  app: AppClient;
  store: Store;
  /** The loaded build: the manifest's version_name, which survives the worker's restarts. */
  loaded: string;
  now: () => number;
  reload: () => void;
  /** An *Insert proof* is in progress: a reload would cut it off. */
  busy: () => boolean | Promise<boolean>;
}

export type UpdateCheck = "current" | "reloading" | "deferred" | "unknown";

export async function checkForUpdate(deps: UpdateDeps): Promise<UpdateCheck> {
  let version: string | null;
  try {
    version = (await deps.app.version()).version;
  } catch {
    return "unknown";
  }
  if (!version || version === deps.loaded) return "current";
  const last = await deps.store.get<{ to: string; at: number }>("lastReload");
  if (last?.to === version && deps.now() - last.at < RETRY_MS) return "current";
  if (await deps.busy()) return "deferred";
  await deps.store.set("lastReload", { from: deps.loaded, to: version, at: deps.now() });
  deps.reload();
  return "reloading";
}
