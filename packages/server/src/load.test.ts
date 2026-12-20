import { appendFile, readFile } from "node:fs/promises";
import { request, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { MONDAY, promptRow, replyRow, toLog } from "@tracedeck/core/fixtures";
import { expect, test } from "vitest";
import { liveEvents } from "./live.js";
import { writePrivateFile } from "./privateFile.js";
import { LogStore } from "./store.js";
import { startHarness, type Harness, type Reply } from "./testing/harness.js";

const row = (index: number): Uint8Array =>
  toLog([
    promptRow(`p${index}`, MONDAY + index * 1000, "Fix the cart again"),
    replyRow(`r${index}`, MONDAY + index * 1000, `m${index}`),
  ]);
const start = () => startHarness(row(0), () => MONDAY + 60_000);

const listen = ({ server, cookie }: Harness): Promise<IncomingMessage> =>
  new Promise((resolve, reject) => {
    const { port, address: host } = server.address;
    request({ host, port, path: "/api/live", headers: { cookie } }, resolve)
      .on("error", reject)
      .end();
  });

test("200 open live connections all get an update", async () => {
  const harness = await start();
  const streams = await Promise.all(
    Array.from({ length: 200 }, () => listen(harness)),
  );
  const updates = streams.map(
    (stream) =>
      new Promise<void>((resolve) => {
        let received = "";
        stream.on("data", (chunk: Buffer) => {
          received += chunk.toString();
          if (received.includes("event: changed")) resolve();
        });
        stream.on("error", () => undefined);
      }),
  );
  await appendFile(harness.log, row(1));
  await Promise.all(updates);
  for (const stream of streams) stream.destroy();
  expect((await harness.get("/api/summary")).status).toBe(200);
}, 30_000);

test("1,000 quick requests are all answered", async () => {
  const { get } = await start();
  const replies: Reply[] = [];
  // Opening all at once would only test how many the operating system lets wait.
  const askInTurn = async (): Promise<void> => {
    for (let asked = 0; asked < 20; asked += 1)
      replies.push(
        await get(asked % 2 === 0 ? "/api/summary" : "/api/sessions/session-1"),
      );
  };
  await Promise.all(Array.from({ length: 50 }, askInTurn));
  expect(replies).toHaveLength(1000);
  expect(new Set(replies.map(({ status }) => status))).toEqual(new Set([200]));
}, 60_000);

test("a page that stops reading is dropped, and the others are not", () => {
  const client = (writableLength: number) => {
    const log: string[] = [];
    const response = {
      writableLength,
      write: () => log.push("write"),
      destroy: () => log.push("destroy"),
      end: () => undefined,
      on: () => undefined,
    };
    return { log, response: response as unknown as ServerResponse };
  };
  const live = liveEvents(
    () => Promise.resolve([]),
    () => MONDAY,
  );
  const [slow, normal] = [client(2_000_000), client(0)];
  live.connect(slow.response);
  live.connect(normal.response);
  live.changed();
  live.close();
  expect(slow.log).toEqual(["write", "destroy"]);
  expect(normal.log).toEqual(["write", "write"]);
});

test("two copies of TraceDeck on the same logs leave a good cache", async () => {
  const { home, log } = await start();
  const open = () =>
    LogStore.open({ home, onProgress: () => undefined, warn: () => undefined });
  const stores = await Promise.all([open(), open()]);
  for (let round = 1; round < 6; round += 1) {
    await appendFile(log, row(round));
    await Promise.all(
      stores.map(async (store) => {
        await store?.refresh();
        // Windows may refuse to replace a file that the other copy is replacing.
        await store?.save().catch(() => undefined);
      }),
    );
  }
  const saved = await readFile(join(home, ".tracedeck", "cache.json"), "utf8");
  expect(JSON.parse(saved.split("\n")[1] ?? "")).toHaveLength(1);
  expect((await open())?.sessions[0]?.prompts).toHaveLength(6);
});

test("a file is replaced even while another program keeps reading it", async () => {
  const { home } = await start();
  const path = join(home, "busy.txt");
  await writePrivateFile(path, "0");
  let isDone = false;
  const read = async (): Promise<void> => {
    while (!isDone) {
      await readFile(path);
      await setTimeout(20);
    }
  };
  const reader = read();
  for (let round = 1; round <= 20; round += 1)
    await writePrivateFile(path, String(round));
  isDone = true;
  await reader;
  expect(await readFile(path, "utf8")).toBe("20");
}, 30_000);
