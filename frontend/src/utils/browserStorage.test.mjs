import assert from "node:assert/strict";
import test from "node:test";
import { browserStorage } from "./browserStorage.mjs";

test("a blocked localStorage reads as no storage instead of throwing", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  try {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new DOMException("The operation is insecure.", "SecurityError"); } });
    assert.equal(browserStorage(), null);
    const store = { getItem: () => null };
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: store });
    assert.equal(browserStorage(), store);
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  }
});
