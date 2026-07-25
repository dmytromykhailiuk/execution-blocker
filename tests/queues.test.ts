import { describe, expect, it } from "vitest";
import { DEFAULT_QUEUE, createExecutionBlocker } from "../src/index";
import { tick } from "./helpers";

describe("independent queues", () => {
  it("different ids never block each other", async () => {
    const blocker = createExecutionBlocker();
    await blocker.block("a"); // held, never released

    let bAcquired = false;
    blocker.block("b").then((release) => {
      bAcquired = true;
      release();
    });

    await tick();
    expect(bAcquired).toBe(true);
  });

  it("interleaves two queues independently", async () => {
    const blocker = createExecutionBlocker();
    const order: string[] = [];

    const a1 = await blocker.block("a");
    const b1 = await blocker.block("b");
    blocker.block("a").then((release) => {
      order.push("a2");
      release();
    });
    blocker.block("b").then((release) => {
      order.push("b2");
      release();
    });

    b1();
    await tick();
    expect(order).toEqual(["b2"]);

    a1();
    await tick();
    expect(order).toEqual(["b2", "a2"]);
  });

  it("blockers are isolated from each other", async () => {
    const first = createExecutionBlocker();
    const second = createExecutionBlocker();

    await first.block("q"); // held, never released

    let acquired = false;
    second.block("q").then((release) => {
      acquired = true;
      release();
    });

    await tick();
    expect(acquired).toBe(true);
  });
});

describe("isLocked / pending", () => {
  it("reports a free queue as unlocked with zero pending", () => {
    const blocker = createExecutionBlocker();
    expect(blocker.isLocked("q")).toBe(false);
    expect(blocker.pending("q")).toBe(0);
  });

  it("counts the holder and every waiter", async () => {
    const blocker = createExecutionBlocker();
    const first = await blocker.block("q");
    const second = blocker.block("q");
    const third = blocker.block("q");

    expect(blocker.isLocked("q")).toBe(true);
    expect(blocker.pending("q")).toBe(3);

    first();
    expect(blocker.pending("q")).toBe(2);
    (await second)();
    expect(blocker.pending("q")).toBe(1);
    (await third)();
    expect(blocker.pending("q")).toBe(0);
    expect(blocker.isLocked("q")).toBe(false);
  });

  it("defaults to the default queue", async () => {
    const blocker = createExecutionBlocker();
    const release = await blocker.block();

    expect(blocker.isLocked()).toBe(true);
    expect(blocker.isLocked(DEFAULT_QUEUE)).toBe(true);
    expect(blocker.pending()).toBe(1);
    expect(blocker.pending(DEFAULT_QUEUE)).toBe(1);

    release();
    expect(blocker.isLocked()).toBe(false);
  });

  it("tracks queues separately", async () => {
    const blocker = createExecutionBlocker();
    await blocker.block("a");
    expect(blocker.isLocked("a")).toBe(true);
    expect(blocker.isLocked("b")).toBe(false);
    expect(blocker.pending("a")).toBe(1);
    expect(blocker.pending("b")).toBe(0);
  });
});
