import assert from "node:assert/strict";
import { test } from "node:test";
import { parseUint } from "./env.ts";

test("parseUint: 未設定なら fallback", () => {
  assert.equal(parseUint("X", undefined, "3"), 3);
});

test("parseUint: 数字だけなら通す", () => {
  assert.equal(parseUint("X", "0", "3"), 0);
  assert.equal(parseUint("X", "12", "3"), 12);
});

for (const bad of ["", " ", "1.5", "-1", "a", " 1"]) {
  test(`parseUint: ${JSON.stringify(bad)} は例外`, () => {
    assert.throws(() => parseUint("X", bad, "3"), /X/);
  });
}
