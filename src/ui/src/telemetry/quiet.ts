const CHECK_MS = 250;
const QUIET_MS = 500;
const GIVE_UP_MS = 30_000;
/** A check this late was held up by a busy browser, which had no chance to start a load either. */
const LATE_MS = 100;

const watching = new Set<QuietWatch>();

/** A load that someone was waiting for has finished. */
export function loadFinished(startedAt: number, endedAt: number): void {
  for (const watch of watching) if (startedAt >= watch.start) watch.finishedAt(endedAt);
}

export function inView(image: HTMLImageElement): boolean {
  const box = image.getBoundingClientRect();
  return box.bottom > 0 && box.top < window.innerHeight && box.width > 0;
}

export const picturesLoading = () =>
  Array.from(document.images).some((image) => !image.complete && inView(image));

interface Ending {
  loading: () => boolean;
  /** Not over yet, however quiet it is. */
  held?: () => boolean;
  /** Given when the last load finished, not when the half second was up. */
  onQuiet: (lastEnd: number) => void;
  onGiveUp: () => void;
}

/** Waits from `start` until nothing is loading and nothing has finished for half a second. */
export class QuietWatch {
  private lastEnd: number;
  private quietFrom: number;
  private checkedAt: number;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    readonly start: number,
    private readonly ending: Ending,
  ) {
    this.lastEnd = this.quietFrom = this.checkedAt = start;
    watching.add(this);
    requestAnimationFrame(() => this.finishedAt(performance.now()));
    this.timer = setTimeout(this.check, CHECK_MS);
  }

  finishedAt(time: number) {
    this.lastEnd = Math.max(this.lastEnd, time);
    this.quietFrom = Math.max(this.quietFrom, time);
  }

  stop() {
    clearTimeout(this.timer);
    watching.delete(this);
  }

  private readonly check = () => {
    const now = performance.now();
    if (now - this.checkedAt > CHECK_MS + LATE_MS) this.quietFrom = now;
    this.checkedAt = now;
    if (this.ending.loading()) this.finishedAt(now);
    if (now - this.quietFrom >= QUIET_MS && !this.ending.held?.()) {
      this.stop();
      this.ending.onQuiet(this.lastEnd);
    } else if (now - this.start >= GIVE_UP_MS) {
      this.stop();
      this.ending.onGiveUp();
    } else {
      this.timer = setTimeout(this.check, CHECK_MS);
    }
  };
}
