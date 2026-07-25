/**
 * Promise-based FIFO execution lock with independent queues per id —
 * run async logic strictly one at a time. Zero dependencies.
 */

/**
 * Releases the lock acquired by `block()`. Idempotent — calling it more
 * than once is a safe no-op.
 */
export type Release = () => void;

export interface ExecutionBlocker {
  /**
   * Wait for every earlier holder of `id` to release, then acquire the lock.
   * Resolves with the `release` function for this hold — call it (ideally in
   * a `finally`) or the queue stays blocked forever. Prefer `run()` unless
   * acquire and release genuinely live in different places.
   */
  readonly block: (id?: string) => Promise<Release>;
  /**
   * Acquire the lock, run `fn`, release — even when `fn` throws. Resolves
   * with `fn`'s result and rejects with its error; the queue moves on either
   * way.
   */
  readonly run: {
    <T>(fn: () => T | Promise<T>): Promise<T>;
    <T>(id: string, fn: () => T | Promise<T>): Promise<T>;
  };
  /** Whether anything currently holds or waits for the `id` queue. */
  readonly isLocked: (id?: string) => boolean;
  /** How many holds are active on the `id` queue — the current one plus everyone waiting. */
  readonly pending: (id?: string) => number;
}

/** The queue used when `block()` / `run()` / `isLocked()` are called without an id. */
export const DEFAULT_QUEUE = "default";

export const createExecutionBlocker = (): ExecutionBlocker => {
  const queues = new Map<string, Promise<void>>();
  const counts = new Map<string, number>();

  const block = async (id: string = DEFAULT_QUEUE): Promise<Release> => {
    // The tail is replaced synchronously, before any await — so the queue
    // position is decided by the order of block() calls, not by how the
    // event loop happens to schedule the awaits below. FIFO is guaranteed.
    const currentTail = queues.get(id) ?? Promise.resolve();

    let releaseLock!: () => void;
    const myLock = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });

    const newTail = currentTail.then(() => myLock);
    queues.set(id, newTail);
    counts.set(id, (counts.get(id) ?? 0) + 1);

    await currentTail;

    let released = false;
    return () => {
      if (released) return;
      released = true;

      releaseLock();

      const left = (counts.get(id) ?? 1) - 1;
      if (left > 0) {
        counts.set(id, left);
      } else {
        counts.delete(id);
      }
      // Only the last hold in line may drop the queue — if someone queued
      // after us, the tail has moved on and belongs to them.
      if (queues.get(id) === newTail) {
        queues.delete(id);
      }
    };
  };

  async function run<T>(
    idOrFn: string | (() => T | Promise<T>),
    fn?: () => T | Promise<T>,
  ): Promise<T> {
    const id = typeof idOrFn === "string" ? idOrFn : DEFAULT_QUEUE;
    const task = typeof idOrFn === "function" ? idOrFn : fn;
    if (typeof task !== "function") {
      throw new TypeError("[execution-blocker] run() expects a function to execute");
    }

    const release = await block(id);
    try {
      return await task();
    } finally {
      release();
    }
  }

  const isLocked = (id: string = DEFAULT_QUEUE) => queues.has(id);

  const pending = (id: string = DEFAULT_QUEUE) => counts.get(id) ?? 0;

  return Object.freeze({ block, run, isLocked, pending });
};
