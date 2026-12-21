import { describe, expect, test } from "vitest";
import { randomText } from "./fixtures.js";
import {
  entropy,
  hasLowEntropy,
  hasTestWord,
  isDocumentationKey,
  isTestPath,
  testReasonOf,
} from "./testValues.js";

describe("test values", () => {
  test("knows the keys that documentation prints", () => {
    expect(isDocumentationKey("AKIAIOSFODNN7EXAMPLE")).toBe(true);
    expect(isDocumentationKey("wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY")).toBe(
      true,
    );
    expect(isDocumentationKey("AKIAIOSFODNN7EXAMPLF")).toBe(false);
  });

  test.each([
    // Joined here, so secret scanners do not take the made-up key for a real one.
    ["sk", "test", "51abcdefghijklmnopqrstuv"].join("_"),
    "ghp_fake_token_for_docs_0000000",
    "AKIAXXXXXXXXXXXXXXXX",
    "password-dummy-value-here",
    "my.sample.key.value.1234",
    "xoxb-xxxx-xxxx-xxxxxxxxxxxx",
    "sk-ant-EXAMPLEKEY1234567890",
  ])("a whole test word marks %s", (value) => {
    expect(hasTestWord(value)).toBe(true);
  });

  test.each([
    "ghp_Rtestq8ZfakeL0dummyW3sampleQ",
    "AKIA2TESTZ7QW9KX4M1P",
    "contested-attestation",
  ])("letters inside a longer word do not mark %s", (value) => {
    expect(hasTestWord(value)).toBe(false);
  });

  test("finds very low entropy, not random keys", () => {
    expect(entropy("aaaaaaaaaaaaaaaa")).toBe(0);
    expect(hasLowEntropy("sk-ant-aaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe(true);
    expect(hasLowEntropy("1212121212121212")).toBe(true);
    expect(hasLowEntropy(`ghp_${randomText(36)}`)).toBe(false);
    expect(hasLowEntropy("3f9a0c41d7e28b65")).toBe(false);
  });

  test.each([
    ["/home/a/shop/test/keys.ts", true],
    ["C:\\work\\shop\\tests\\keys.ts", true],
    ["/home/a/shop/src/__tests__/auth.ts", true],
    ["/home/a/shop/fixtures/env", true],
    ["/home/a/shop/src/auth.spec.ts", true],
    ["/home/a/shop/src/auth.test.tsx", true],
    ["/home/a/shop/src/latest/keys.ts", false],
    ["/home/a/shop/.env", false],
    ["/home/a/contest/env.ts", false],
  ])("%s is in a test folder or file: %s", (path, expected) => {
    expect(isTestPath(path)).toBe(expected);
  });

  test("a real-looking random key needs attention", () => {
    for (let index = 0; index < 200; index += 1) {
      expect(testReasonOf(`ghp_${randomText(36)}`)).toBeNull();
      expect(testReasonOf(`AKIA${randomText(16).toUpperCase()}`)).toBeNull();
    }
  });

  test("names the first reason that applies", () => {
    expect(testReasonOf("AKIAIOSFODNN7EXAMPLE")).toBe("documentation");
    expect(testReasonOf(["sk", "test", "Qm7Rv2Lx9Pd4Wn8Kc3Hz"].join("_"))).toBe(
      "test-word",
    );
    expect(testReasonOf("aaaaaaaaaaaaaaaaaaaa")).toBe("low-entropy");
  });
});
