import { type ComponentType, lazy, useState } from "react";
import { picturesLoading, QuietWatch } from "./telemetry/quiet";
import { pendingReads } from "./telemetry/session";

/** Code in files of its own, for something a page doesn't show at first. */
export interface LazyChunk<M> {
  /** Loads it now, for a page that is about to need it. */
  ahead: () => void;
  /** Loads it now and gives it. What failed is tried again. */
  load: () => Promise<M>;
  /** It, once it has been loaded, for what shows it in the press that asks for it. */
  arrived: () => M | undefined;
  /** Loads it once the page's reads and pictures are in and have been for half a second. Answers
   * what calls that off. It goes by timers: a page that draws every frame may never be idle. */
  whenQuiet: () => () => void;
  /** A component of it. Rendered inside `Suspense`: it waits for the code when that hasn't
   * arrived, and shows at once, with no wait drawn, when it has. */
  part: <P extends object>(pick: (module: M) => ComponentType<P>) => ComponentType<P>;
}

export function lazyChunk<M>(load: () => Promise<M>): LazyChunk<M> {
  let arrived: M | undefined;
  let loading: Promise<M> | undefined;

  function get(): Promise<M> {
    loading ??= load().then(
      (module) => (arrived = module),
      (error: unknown) => {
        // Not kept, so a press after a failed load ahead tries again.
        loading = undefined;
        throw error;
      },
    );
    return loading;
  }

  // Whoever needs the code hears of a failure; nobody waits for it here.
  const ahead = () => void get().catch(() => undefined);

  return {
    ahead,
    load: get,
    arrived: () => arrived,
    whenQuiet: () => {
      const watch = new QuietWatch(performance.now(), {
        loading: () => pendingReads() > 0 || picturesLoading(),
        onQuiet: ahead,
        onGiveUp: ahead,
      });
      return () => watch.stop();
    },
    part: <P extends object>(pick: (module: M) => ComponentType<P>) => {
      const Awaited = lazy(() => get().then((module) => ({ default: pick(module) })));
      return function Part(props: P) {
        // Chosen once: swapping them later would mount the part again.
        const [Shown] = useState<ComponentType<P>>(() =>
          arrived === undefined ? Awaited : pick(arrived),
        );
        return <Shown {...props} />;
      };
    },
  };
}
