/** The `subscribe` half of a `useSyncExternalStore` store: who to tell when its snapshot changes. */
export class Listeners {
  private readonly all = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.all.add(listener);
    return () => void this.all.delete(listener);
  };

  notify() {
    for (const listener of this.all) listener();
  }
}
