import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import { ownerIn } from "./peer.js";
import { startHarness } from "./testing/harness.js";

const HEADER =
  "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode";
const line = (local: string, remote: string, uid: number): string =>
  `   1: ${local} ${remote} 01 00000000:00000000 00:00000000 00000000  ${uid}        0 12345 1 0000000000000000 20 4 30 10 -1`;

describe("the owner of a connection", () => {
  // Port 8000 is 1F40, and port 50000 is C350.
  const table = [
    HEADER,
    line("0100007F:1F40", "00000000:0000", 1000),
    line("0100007F:1F40", "0100007F:C350", 1000),
    line("0100007F:C350", "0100007F:1F40", 1001),
    line("0100007F:C351", "0100007F:1F40", 1002),
  ].join("\n");

  test("is read from the client's side of it", () => {
    expect(ownerIn(table, 50_000, 8000)).toBe(1001);
    expect(ownerIn(table, 50_001, 8000)).toBe(1002);
  });

  test("is unknown without a matching line", () => {
    expect(ownerIn(table, 50_002, 8000)).toBeNull();
    expect(ownerIn("", 50_000, 8000)).toBeNull();
    expect(ownerIn("\nbroken\n1 2 3", 50_000, 8000)).toBeNull();
  });
});

function canBecomeNobody(): boolean {
  if (process.platform !== "linux") return false;
  try {
    execFileSync("sudo", ["-n", "-u", "nobody", "curl", "--version"]);
    return true;
  } catch {
    return false;
  }
}

test.skipIf(!canBecomeNobody())(
  "another user of this computer gets no answer, even with the link",
  async () => {
    const { server } = await startHarness("");
    const url = server.newSignInUrl();
    const ask = (program: string, ...args: string[]) =>
      promisify(execFile)(program, [...args, "-s", "-i", url]);
    await expect(ask("sudo", "-n", "-u", "nobody", "curl")).rejects.toThrow();
    expect((await ask("curl")).stdout).toContain("200 OK");
  },
);
