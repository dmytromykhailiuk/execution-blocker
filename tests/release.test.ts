import { describe, expect, it } from "vitest";
import { createExecutionBlocker } from "../src/index";
import { tick } from "./helpers";

describe("release", () => {
  it("is idempotent — a double release frees exactly one waiter", async () => {
    const blocker = createExecutionBlocker();
    const first = await blocker.block("q");

    let secondAcquired = false;
    let thirdAcquired = false;
    const second = blocker.block("q").then((release) => {
      secondAcquired = true;
      return release;
    });
    blocker.block("q").then((release) => {
      thirdAcquired = true;
      return release;
    });

    first();
    first(); // second call must be a no-op
    await tick();

    expect(secondAcquired).toBe(true);
    expect(thirdAcquired).toBe(false);

    (await second)();
    await tick();
    expect(thirdAcquired).toBe(true);
  });

  it("does not corrupt pending counts when called twice", async () => {
    const blocker = createExecutionBlocker();
    const first = await blocker.block("q");
    const second = blocker.block("q");

    expect(blocker.pending("q")).toBe(2);
    first();
    first();
    expect(blocker.pending("q")).toBe(1);

    (await second)();
    expect(blocker.pending("q")).toBe(0);
  });

  it("cleans the queue up after the last hold releases", async () => {
    const blocker = createExecutionBlocker();
    const release = await blocker.block("q");
    expect(blocker.isLocked("q")).toBe(true);

    release();
    expect(blocker.isLocked("q")).toBe(false);
    expect(blocker.pending("q")).toBe(0);
  });

  it("keeps the queue alive while someone is still waiting", async () => {
    const blocker = createExecutionBlocker();
    const first = await blocker.block("q");
    const second = blocker.block("q");

    first();
    expect(blocker.isLocked("q")).toBe(true);

    (await second)();
    expect(blocker.isLocked("q")).toBe(false);
  });

  it("a released queue starts fresh — the next block resolves immediately", async () => {
    const blocker = createExecutionBlocker();
    (await blocker.block("q"))();

    let acquired = false;
    blocker.block("q").then((release) => {
      acquired = true;
      release();
    });
    await tick();
    expect(acquired).toBe(true);
  });
});
