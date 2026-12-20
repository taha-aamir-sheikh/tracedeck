import { EventEmitter } from "node:events";
import type { FSWatcher } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { watchLogs } from "./watch.js";

type Start = NonNullable<Parameters<typeof watchLogs>[2]>;
type OnEvent = (event: string, name: string | null) => void;

const refresh = vi.fn<() => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  refresh.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

/** A watcher that the test drives by hand. */
function fakeWatch(): { start: Start; emitter: EventEmitter; fire: OnEvent } {
  const emitter = Object.assign(new EventEmitter(), { close: vi.fn() });
  let listener: OnEvent = () => undefined;
  const start = ((_path: string, _options: object, onEvent: OnEvent) => {
    listener = onEvent;
    return emitter as unknown as FSWatcher;
  }) as unknown as Start;
  return {
    start,
    emitter,
    fire: (event, name) => {
      listener(event, name);
    },
  };
}

test("a burst of changes becomes one refresh", async () => {
  const { start, fire } = fakeWatch();
  const watcher = watchLogs("logs", refresh, start);
  expect(watcher.mode).toBe("watching");
  for (let i = 0; i < 50; i += 1) fire("change", "shop/a.jsonl");
  fire("change", "shop/notes.txt");
  await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(1);
  fire("change", "shop/notes.txt");
  await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(1);
  watcher.close();
});

test("a change during a refresh leads to one more, even if the first failed", async () => {
  const { start, fire } = fakeWatch();
  let fail: (error: Error) => void = () => undefined;
  refresh.mockImplementationOnce(
    () => new Promise((_resolve, reject) => (fail = reject)),
  );
  const watcher = watchLogs("logs", refresh, start);
  fire("change", "shop/a.jsonl");
  await vi.advanceTimersByTimeAsync(1000);
  fire("change", "shop/a.jsonl");
  fire("change", "shop/a.jsonl");
  await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(1);
  fail(new Error("locked"));
  await vi.advanceTimersByTimeAsync(1000);
  expect(refresh).toHaveBeenCalledTimes(2);
  watcher.close();
});

test("polls every 2 seconds where watching is not supported", async () => {
  const watcher = watchLogs("logs", refresh, () => {
    throw new Error("not supported");
  });
  expect(watcher.mode).toBe("polling");
  await vi.advanceTimersByTimeAsync(6500);
  expect(refresh).toHaveBeenCalledTimes(3);
  watcher.close();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(refresh).toHaveBeenCalledTimes(3);
});

test("falls back to polling when the watcher breaks", async () => {
  const { start, emitter } = fakeWatch();
  const watcher = watchLogs("logs", refresh, start);
  emitter.emit("error", new Error("too many files"));
  expect(watcher.mode).toBe("polling");
  await vi.advanceTimersByTimeAsync(2500);
  expect(refresh).toHaveBeenCalledTimes(1);
  watcher.close();
});
