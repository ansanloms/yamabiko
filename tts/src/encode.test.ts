import assert from "node:assert/strict";
import { test } from "node:test";
import { runProcess } from "./encode.ts";

const wav = new Uint8Array([1, 2, 3]);

test("runProcess: 標準出力を返す", async () => {
  const out = await runProcess("cat", [], wav);
  assert.deepEqual(new Uint8Array(out), wav);
});

test("runProcess: 失敗は reject", async () => {
  await assert.rejects(runProcess("false", [], wav), /failed/);
});

test("runProcess: 固まったらタイムアウトで reject", async () => {
  const started = Date.now();
  await assert.rejects(runProcess("sleep", ["30"], wav, 100), /timed out/);
  assert.ok(Date.now() - started < 5000);
});
