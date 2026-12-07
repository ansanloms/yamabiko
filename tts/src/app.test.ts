import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "./app.ts";
import type { Encode } from "./encode.ts";

const speakers = [
  {
    name: "四国めたん",
    speaker_uuid: "a",
    styles: [
      { id: 2, name: "ノーマル", type: "talk" },
      { id: 0, name: "あまあま", type: "talk" },
      { id: 6000, name: "歌", type: "sing" },
    ],
  },
  {
    name: "ずんだもん",
    speaker_uuid: "b",
    styles: [
      { id: 3, name: "ノーマル", type: "streaming_talk" },
      { id: 1, name: "あまあま" },
    ],
  },
];

type Call = { path: string; method: string; body: unknown };

function fakeVoicevox(
  options: { failOn?: string; speakersBody?: unknown } = {},
) {
  const calls: Call[] = [];
  const fetchFn = (async (
    input: string | URL | Request,
    init?: RequestInit,
  ) => {
    const url = new URL(String(input));
    const path = url.pathname;
    calls.push({
      path: path + url.search,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    if (path === options.failOn) {
      return new Response("boom", { status: 500 });
    }
    if (path === "/speakers") {
      return Response.json(options.speakersBody ?? speakers);
    }
    if (path === "/audio_query") {
      return Response.json({ speedScale: 1, pitchScale: 0 });
    }
    return new Response(new Uint8Array([1, 2, 3]));
  }) as typeof fetch;
  return { calls, fetchFn };
}

function setup(options: Parameters<typeof fakeVoicevox>[0] = {}) {
  const fake = fakeVoicevox(options);
  const encoded: string[] = [];
  const encode: Encode = async (wav, format) => {
    encoded.push(format);
    return new Uint8Array([...wav, 9]);
  };
  const app = createApp({
    voicevoxUrl: "http://voicevox:50021",
    defaultVoice: 3,
    fetchFn: fake.fetchFn,
    encode,
  });
  return { ...fake, encoded, app };
}

function speech(app: ReturnType<typeof setup>["app"], body: unknown) {
  return app.request("/v1/audio/speech", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/** 合成に使われたスタイル ID。 */
function usedSpeaker(calls: Call[]): string | null {
  const call = calls.find((c) => c.path.startsWith("/synthesis"));
  return call
    ? new URL(`http://x${call.path}`).searchParams.get("speaker")
    : null;
}

test("GET /health", async () => {
  const { app } = setup();
  const res = await app.request("/health");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: "ok" });
});

test("GET /v1/models は tts-1 だけ返す", async () => {
  const { app } = setup();
  const body = (await (await app.request("/v1/models")).json()) as {
    data: { id: string }[];
  };
  assert.deepEqual(
    body.data.map((m) => m.id),
    ["tts-1"],
  );
});

const voiceCases: [string, unknown, string][] = [
  ["1. 数字のスタイル ID", "1", "1"],
  ["2. 話者名:スタイル名", "四国めたん:あまあま", "0"],
  ["3. 話者名は先頭のスタイル", "四国めたん", "2"],
  ["4. 当たらなければ既定", "存在しない", "3"],
  ["4. 省略なら既定", undefined, "3"],
  ["1. 数字で /speakers に無ければ既定", "999", "3"],
  ["歌唱用のスタイル ID は解決しない", "6000", "3"],
  ["{id} 形式", { id: "四国めたん:ノーマル" }, "2"],
  ["数値のスタイル ID", 2, "2"],
  ["{id} に数値のスタイル ID", { id: 2 }, "2"],
  ["小数は当たらず既定", 1.5, "3"],
];

for (const [name, voice, expected] of voiceCases) {
  test(`voice: ${name}`, async () => {
    const { app, calls } = setup();
    const res = await speech(app, { input: "こんにちは", voice });
    assert.equal(res.status, 200);
    assert.equal(usedSpeaker(calls), expected);
    await res.body?.cancel();
  });
}

test("speed は speedScale に入る", async () => {
  const { app, calls } = setup();
  const res = await speech(app, { input: "a", speed: 1.5 });
  assert.equal(res.status, 200);
  const synthesis = calls.find((c) => c.path.startsWith("/synthesis"));
  assert.deepEqual(synthesis?.body, { speedScale: 1.5, pitchScale: 0 });
  assert.equal(synthesis?.method, "POST");
  await res.body?.cancel();
});

test("audio_query に text と speaker を query で渡す", async () => {
  const { app, calls } = setup();
  const res = await speech(app, { input: "a b&c" });
  await res.body?.cancel();
  const query = calls.find((c) => c.path.startsWith("/audio_query"));
  const params = new URL(`http://x${query?.path}`).searchParams;
  assert.equal(params.get("text"), "a b&c");
  assert.equal(params.get("speaker"), "3");
});

const badRequests: [string, unknown, string | null][] = [
  ["input が無い", {}, "input"],
  ["input が空", { input: "" }, "input"],
  ["input が文字列でない", { input: 1 }, "input"],
  ["speed が小さすぎる", { input: "a", speed: 0.1 }, "speed"],
  ["speed が大きすぎる", { input: "a", speed: 4.1 }, "speed"],
  ["speed が数値でない", { input: "a", speed: "1" }, "speed"],
  ["未知の形式", { input: "a", response_format: "ogg" }, "response_format"],
  ["sse", { input: "a", stream_format: "sse" }, "stream_format"],
  [
    "stream_format の打ち間違い",
    { input: "a", stream_format: "audi" },
    "stream_format",
  ],
  ["input が長すぎる", { input: "a".repeat(4097) }, "input"],
];

for (const [name, body, param] of badRequests) {
  test(`400: ${name}`, async () => {
    const { app, calls } = setup();
    const res = await speech(app, body);
    assert.equal(res.status, 400);
    const json = (await res.json()) as {
      error: { type: string; param: string | null };
    };
    assert.equal(json.error.type, "invalid_request_error");
    assert.equal(json.error.param, param);
    assert.equal(calls.length, 0, "合成の前に弾く");
  });
}

test("400: JSON でない本文", async () => {
  const { app } = setup();
  const res = await app.request("/v1/audio/speech", {
    method: "POST",
    body: "not json",
  });
  assert.equal(res.status, 400);
  await res.body?.cancel();
});

test("stream_format: audio は通す", async () => {
  const { app } = setup();
  const res = await speech(app, { input: "a", stream_format: "audio" });
  assert.equal(res.status, 200);
  await res.body?.cancel();
});

test("stream_format: null は通す", async () => {
  const { app } = setup();
  const res = await speech(app, { input: "a", stream_format: null });
  assert.equal(res.status, 200);
  await res.body?.cancel();
});

test("input: 4096 文字は通す", async () => {
  const { app } = setup();
  const res = await speech(app, { input: "a".repeat(4096) });
  assert.equal(res.status, 200);
  await res.body?.cancel();
});

const contentTypes: [string, string][] = [
  ["mp3", "audio/mpeg"],
  ["opus", "audio/ogg"],
  ["aac", "audio/aac"],
  ["flac", "audio/flac"],
  ["pcm", "audio/pcm"],
  ["wav", "audio/wav"],
];

for (const [format, type] of contentTypes) {
  test(`Content-Type: ${format}`, async () => {
    const { app, encoded } = setup();
    const res = await speech(app, { input: "a", response_format: format });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), type);
    assert.deepEqual(encoded, [format]);
    assert.deepEqual(
      new Uint8Array(await res.arrayBuffer()),
      new Uint8Array([1, 2, 3, 9]),
    );
  });
}

test("response_format の既定は mp3", async () => {
  const { app, encoded } = setup();
  const res = await speech(app, { input: "a" });
  assert.equal(res.headers.get("content-type"), "audio/mpeg");
  assert.deepEqual(encoded, ["mp3"]);
  await res.body?.cancel();
});

for (const failOn of ["/speakers", "/audio_query", "/synthesis"]) {
  test(`VOICEVOX の ${failOn} が失敗したら 502`, async () => {
    const { app } = setup({ failOn });
    const res = await speech(app, { input: "a" });
    assert.equal(res.status, 502);
    const json = (await res.json()) as { error: { type: string } };
    assert.equal(json.error.type, "api_error");
  });
}

test("VOICEVOX に繋がらなければ 502", async () => {
  const app = createApp({
    voicevoxUrl: "http://voicevox:50021",
    defaultVoice: 3,
    fetchFn: (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch,
  });
  const res = await speech(app, { input: "a" });
  assert.equal(res.status, 502);
  await res.body?.cancel();
});

test("変換の失敗は 500", async () => {
  const fake = fakeVoicevox();
  const app = createApp({
    voicevoxUrl: "http://voicevox:50021",
    defaultVoice: 3,
    fetchFn: fake.fetchFn,
    encode: async () => {
      throw new Error("ffmpeg failed");
    },
  });
  const res = await speech(app, { input: "a" });
  assert.equal(res.status, 500);
  await res.body?.cancel();
});

test("/speakers は 2 回目以降キャッシュを使う", async () => {
  const { app, calls } = setup();
  for (let i = 0; i < 2; i++) {
    const res = await speech(app, { input: "a" });
    await res.body?.cancel();
  }
  assert.equal(calls.filter((c) => c.path === "/speakers").length, 1);
});
