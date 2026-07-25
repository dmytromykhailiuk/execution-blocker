import { describe, expect, it } from "vitest";
import { createExecutionBlocker } from "../src/index";
import { tick } from "./helpers";

describe("block", () => {
  it("resolves immediately when the queue is free", async () => {
    const blocker = createExecutionBlocker();
    const release = await blocker.block("q");
    expect(typeof release).toBe("function");
    release();
  });

  it("makes the second caller wait until the first releases", async () => {
    const blocker = createExecutionBlocker();
    const first = await blocker.block("q");

    let secondAcquired = false;
    const second = blocker.block("q").then((release) => {
      secondAcquired = true;
      return release;
    });

    await tick();
    expect(secondAcquired).toBe(false);

    first();
    const release = await second;
    expect(secondAcquired).toBe(true);
    release();
  });

  it("hands the lock over in FIFO order", async () => {
    const blocker = createExecutionBlocker();
    const order: number[] = [];

    const holds = [1, 2, 3, 4].map((n) =>
      blocker.block("q").then((release) => {
        order.push(n);
        return release;
      }),
    );

    for (const hold of holds) {
      (await hold)();
    }

    expect(order).toEqual([1, 2, 3, 4]);
  });

  it("never lets two holders run at once", async () => {
    const blocker = createExecutionBlocker();
    let active = 0;
    let maxActive = 0;

    await Promise.all(
      Array.from({ length: 20 }, async () => {
        const release = await blocker.block("q");
        active += 1;
        maxActive = Math.max(maxActive, active);
        await tick();
        active -= 1;
        release();
      }),
    );

    expect(maxActive).toBe(1);
  });

  it("uses the default queue when no id is given", async () => {
    const blocker = createExecutionBlocker();
    const first = await blocker.block();

    let secondAcquired = false;
    const second = blocker.block().then((release) => {
      secondAcquired = true;
      return release;
    });

    await tick();
    expect(secondAcquired).toBe(false);

    first();
    (await second)();
  });

  it("is frozen — methods cannot be reassigned", () => {
    const blocker = createExecutionBlocker();
    expect(Object.isFrozen(blocker)).toBe(true);
    expect(() => {
      // @ts-expect-error intentional runtime probe
      blocker.block = async () => () => {};
    }).toThrow();
  });
});
