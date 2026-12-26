// The storage helper of the pages (src/utils/browser-storage.mjs) must never throw: a browser that blocks its
// storage, has none or has it full would otherwise stop the script that asked for a remembered choice.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";

import { storedText, storeText } from "../../src/utils/browser-storage.mjs";

const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const withStorage = (descriptor) =>
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    ...descriptor,
  });
afterEach(() => {
  if (before) Object.defineProperty(globalThis, "localStorage", before);
  else delete globalThis.localStorage;
});

test("a remembered choice is read, written and removed", () => {
  const kept = new Map();
  withStorage({
    value: {
      getItem: (key) => kept.get(key) ?? null,
      setItem: (key, text) => void kept.set(key, String(text)),
      removeItem: (key) => void kept.delete(key),
    },
  });
  assert.equal(storedText("a"), null);
  assert.equal(storeText("a", "on"), true);
  assert.equal(storedText("a"), "on");
  // an empty text is a choice, not a removal
  assert.equal(storeText("a", ""), true);
  assert.equal(storedText("a"), "");
  assert.equal(storeText("a", null), true);
  assert.equal(kept.size, 0);
});

test("a blocked, missing or full storage forgets the choice instead of throwing", () => {
  withStorage({
    get() {
      throw new Error("SecurityError: the operation is insecure.");
    },
  });
  assert.equal(storedText("a"), null);
  assert.equal(storeText("a", "on"), false);
  assert.equal(storeText("a", null), false);
  withStorage({ value: undefined });
  assert.equal(storedText("a"), null);
  assert.equal(storeText("a", "on"), false);
  withStorage({
    value: {
      getItem: () => "kept",
      setItem() {
        throw new Error("QuotaExceededError");
      },
    },
  });
  assert.equal(storeText("a", "on"), false);
  assert.equal(storedText("a"), "kept");
});

test("the poster reads and writes its choices through the helper only", () => {
  const script = readFileSync(
    new URL(
      "../../src/assets/scripts/certification-poster.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.doesNotMatch(script, /\blocalStorage\b/);
});
