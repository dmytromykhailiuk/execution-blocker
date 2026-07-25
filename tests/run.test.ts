import { describe, expect, it } from "vitest";
import { createExecutionBlocker } from "../src/index";
import { deferred, tick } from "./helpers";

describe("run", () => {
  it("resolves with the function's result", async () => {
    const blocker = createExecutionBlocker();
    await expect(blocker.run("q", async () => 42)).resolves.toBe(42);
  });

  it("supports synchronous functions", async () => {
    const blocker = createExecutionBlocker();
    await expect(blocker.run("q", () => "sync")).resolves.toBe("sync");
  });

  it("uses the default queue when called with just a function", async () => {
    const blocker = createExecutionBlocker();
    const release = await blocker.block();

    let ran = false;
    const result = blocker.run(async () => {
      ran = true;
      return "done";
    });

    await tick();
    expect(ran).toBe(false); // waiting behind the manual hold on the default queue

    release();
    await expect(result).resolves.toBe("done");
  });

  it("executes tasks strictly one after another", async () => {
    const blocker = createExecutionBlocker();
    const events: string[] = [];

    const gate = deferred();
    const first = blocker.run("q", async () => {
      events.push("first:start");
      await gate.promise;
      events.push("first:end");
    });
    const second = blocker.run("q", async () => {
      events.push("second:start");
      events.push("second:end");
    });

    await tick();
    expect(events).toEqual(["first:start"]);

    gate.resolve();
    await Promise.all([first, second]);
    expect(events).toEqual(["first:start", "first:end", "second:start", "second:end"]);
  });

  it("releases the queue when the task throws — and rejects with that error", async () => {
    const blocker = createExecutionBlocker();
    const failure = new Error("task failed");

    await expect(
      blocker.run("q", async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);

    // the queue must not stay blocked
    await expect(blocker.run("q", async () => "next")).resolves.toBe("next");
    expect(blocker.isLocked("q")).toBe(false);
  });

  it("releases the queue when a synchronous task throws", async () => {
    const blocker = createExecutionBlocker();

    await expect(
      blocker.run("q", () => {
        throw new Error("sync failure");
      }),
    ).rejects.toThrow("sync failure");

    expect(blocker.isLocked("q")).toBe(false);
  });

  it("keeps order across a mix of run() and block()", async () => {
    const blocker = createExecutionBlocker();
    const order: string[] = [];

    const manual = await blocker.block("q");
    const task = blocker.run("q", () => {
      order.push("run");
    });
    const waiter = blocker.block("q").then((release) => {
      order.push("block");
      return release;
    });

    manual();
    await task;
    (await waiter)();
    expect(order).toEqual(["run", "block"]);
  });

  it("rejects when called without a function", async () => {
    const blocker = createExecutionBlocker();
    await expect(
      // @ts-expect-error intentional runtime probe
      blocker.run("q"),
    ).rejects.toThrow(TypeError);
    // a bad call must not poison the queue
    expect(blocker.isLocked("q")).toBe(false);
  });

  it("handles many concurrent tasks without interleaving", async () => {
    const blocker = createExecutionBlocker();
    let active = 0;
    let maxActive = 0;
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        blocker.run("q", async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await tick(1);
          active -= 1;
          return i;
        }),
      ),
    );

    expect(maxActive).toBe(1);
    expect(results).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });
});
