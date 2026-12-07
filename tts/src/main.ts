import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { parseUint } from "./env.ts";

const voicevoxUrl = process.env.VOICEVOX_URL ?? "http://voicevox:50021";
const defaultVoice = parseUint(
  "TTS_DEFAULT_VOICE",
  process.env.TTS_DEFAULT_VOICE,
  "3",
);
const port = parseUint("PORT", process.env.PORT, "8000");
if (port <= 0) {
  throw new Error(`PORT が不正: ${process.env.PORT}`);
}

const app = createApp({ voicevoxUrl, defaultVoice });

// コンテナの中で動かすので全 interface で待ち受ける。公開範囲は compose の ports で絞る。
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, (info) => {
  console.error(`yamabiko-tts listening on ${info.address}:${info.port}`);
});
