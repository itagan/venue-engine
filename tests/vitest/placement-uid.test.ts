import { it, vi, expect, afterEach } from "vitest";
import { uid } from "../../packages/venue-placement/src/base";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("prefers native UUID and preserves the receiver", () => {
  const api = {
    randomUUID() {
      expect(this).toBe(api);
      return "native";
    },
  };
  vi.stubGlobal("crypto", api);
  expect(uid()).toBe("native");
});
it("sets UUID version and variant while preserving other bits and zero padding", () => {
  vi.stubGlobal("crypto", {
    getRandomValues: (a: Uint8Array) => {
      a.fill(255);
      a[0] = 1;
      return a;
    },
  });
  expect(uid()).toBe("01ffffff-ffff-4fff-bfff-ffffffffffff");
});
it("fails explicitly without a secure source", () => {
  vi.stubGlobal("crypto", undefined);
  expect(uid).toThrow("Secure random source unavailable");
});
