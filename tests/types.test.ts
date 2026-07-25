import { describe, expectTypeOf, it } from "vitest";
import type { ExecutionBlocker, Release } from "../src/index";
import { createExecutionBlocker } from "../src/index";

describe("types", () => {
  it("createExecutionBlocker returns an ExecutionBlocker", () => {
    expectTypeOf(createExecutionBlocker()).toEqualTypeOf<ExecutionBlocker>();
  });

  it("block resolves with a Release function", () => {
    const blocker = createExecutionBlocker();
    expectTypeOf(blocker.block("q")).toEqualTypeOf<Promise<Release>>();
    expectTypeOf(blocker.block()).toEqualTypeOf<Promise<Release>>();
  });

  it("run infers the task's result type", () => {
    const blocker = createExecutionBlocker();
    expectTypeOf(blocker.run("q", async () => 1)).toEqualTypeOf<Promise<number>>();
    expectTypeOf(blocker.run("q", () => "s")).toEqualTypeOf<Promise<string>>();
    expectTypeOf(blocker.run(async () => true)).toEqualTypeOf<Promise<boolean>>();
  });

  it("isLocked and pending return primitives", () => {
    const blocker = createExecutionBlocker();
    expectTypeOf(blocker.isLocked("q")).toEqualTypeOf<boolean>();
    expectTypeOf(blocker.pending("q")).toEqualTypeOf<number>();
  });
});
