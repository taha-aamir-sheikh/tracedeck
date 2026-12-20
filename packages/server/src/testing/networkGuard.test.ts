import dgram from "node:dgram";
import http from "node:http";
import net from "node:net";
import tls from "node:tls";
import { describe, expect, test } from "vitest";
import { takeAttempts } from "./networkGuard.js";

/** Reserved for documentation, so it belongs to nobody. */
const OUTSIDE = "203.0.113.1";

describe("no outbound network during tests", () => {
  test.each([
    ["net.connect", () => net.connect(443, OUTSIDE)],
    ["net.connect options", () => net.connect({ port: 443, host: OUTSIDE })],
    ["tls.connect", () => tls.connect(443, OUTSIDE)],
    ["http.get", () => http.get(`http://${OUTSIDE}/`)],
    [
      "dgram",
      () => {
        dgram.createSocket("udp4").send("x", 53, OUTSIDE);
      },
    ],
  ])("%s to another computer is blocked and recorded", (_name, connect) => {
    expect(connect).toThrow("must not open a connection");
    expect(takeAttempts()).toEqual([OUTSIDE]);
  });

  test("fetch to another computer is recorded even when its error is ignored", async () => {
    await fetch("http://example.com/").catch(() => undefined);
    expect(takeAttempts()).toEqual(["example.com"]);
  });
});
