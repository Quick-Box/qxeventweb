import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoot, createSignal } from "solid-js";
import { createLiveRows, createThrottled } from "./reactive";

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
};
const flush = () => new Promise(r => setTimeout(r));

describe("createThrottled", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("calls right away, then once per interval during a stream of calls", () => {
    const fn = vi.fn();
    const throttled = createRoot(() => createThrottled(fn, 1000));
    throttled();
    expect(fn).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 25; i++) {
      vi.advanceTimersByTime(100);
      throttled();
    }
    expect(fn).toHaveBeenCalledTimes(3);
    // The last call is not lost, and nothing is called without a further one.
    vi.advanceTimersByTime(10000);
    expect(fn).toHaveBeenCalledTimes(4);
  });

  it("drops the pending call when disposed", () => {
    const fn = vi.fn();
    createRoot(dispose => {
      const throttled = createThrottled(fn, 1000);
      throttled();
      throttled();
      dispose();
    });
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe("createLiveRows", () => {
  it("loads when args are set and keeps only the latest load's rows", async () => {
    const pending = new Map<string, ReturnType<typeof deferred<string[]>>>();
    const [cls, setCls] = createSignal<string | undefined>(undefined);
    const live = createRoot(() => createLiveRows({
      args: () => cls(),
      load: (c: string) => { const d = deferred<string[]>(); pending.set(c, d); return d.promise; },
    }));
    await flush();
    expect(pending.size).toBe(0);

    setCls("A");
    setCls("B");
    await flush();
    expect(live.loading()).toBe(true);

    pending.get("B")!.resolve(["b"]);
    await flush();
    pending.get("A")!.resolve(["a"]);
    await flush();
    expect(live.rows()).toEqual(["b"]);
    expect(live.loading()).toBe(false);
  });
});
