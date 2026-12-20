import type { Layer } from "../layers/core/types";
import { fakeApi, refusal } from "./api";

/** The listing's layer files on the fake server, one per gallery entry, behind one version the
 * server checks on every save. A test changes them to stand in for another device's edit. */
export interface LayerFiles<Entry extends string> {
  files: Record<Entry, Layer[]>;
  version: number;
  /** Refuses every save while set. */
  refuse: Response | null;
  /** Refuses every read while set. */
  unreadable: Response | null;
  /** Holds every read until it settles. */
  reading: Promise<unknown>;
}

/** Serves `GET` and `PUT /api/listings/{name}/layers/{entry}` from `files`: a save with a stale
 * version gets the server's 412. */
export function fakeLayerFiles<Entry extends string>(
  files: Record<Entry, Layer[]>,
): LayerFiles<Entry> {
  const disk: LayerFiles<Entry> = {
    files,
    version: 1,
    refuse: null,
    unreadable: null,
    reading: Promise.resolve(),
  };
  const answer = (entry: Entry) => ({ layers: disk.files[entry], version: `${disk.version}` });
  fakeApi()
    .on("GET", "/api/listings/{name}/layers/{entry}", async ({ params }) => {
      await disk.reading;
      return disk.unreadable ? disk.unreadable.clone() : answer(params.entry as Entry);
    })
    .on("PUT", "/api/listings/{name}/layers/{entry}", ({ params, body }) => {
      if (disk.refuse) return disk.refuse.clone();
      const sent = body as { layers: Layer[]; version: string };
      if (sent.version !== `${disk.version}`) return refusal(412, "stale");
      disk.files[params.entry as Entry] = sent.layers;
      disk.version += 1;
      return answer(params.entry as Entry);
    });
  return disk;
}
