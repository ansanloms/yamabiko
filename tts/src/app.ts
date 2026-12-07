import { Hono } from "hono";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  contentTypes,
  encode as defaultEncode,
  formats,
  isFormat,
} from "./encode.ts";
import type { Encode, Format } from "./encode.ts";
import { resolveVoice } from "./voice.ts";
import { createVoicevox, VoicevoxError } from "./voicevox.ts";

export type AppOptions = {
  voicevoxUrl: string;
  /** VOICEVOX のスタイル ID。 */
  defaultVoice: number;
  fetchFn?: typeof fetch;
  encode?: Encode;
};

const minSpeed = 0.25;
const maxSpeed = 4.0;
/** input の最大文字数 (JavaScript の length)。長文が VOICEVOX を占有し続けるのを防ぐ。 */
const maxInputLength = 4096;

/** 非負の整数の数値は、スタイル ID として文字列に直す。 */
function voiceId(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return String(value);
  }
  return undefined;
}

function errorResponse(
  c: Context,
  status: ContentfulStatusCode,
  type: string,
  message: string,
  param: string | null = null,
  code: string | null = null,
) {
  return c.json({ error: { message, type, param, code } }, status);
}

function invalid(c: Context, message: string, param: string | null) {
  return errorResponse(c, 400, "invalid_request_error", message, param);
}

export function createApp(options: AppOptions) {
  const voicevox = createVoicevox({
    url: options.voicevoxUrl,
    fetchFn: options.fetchFn,
  });
  const encode = options.encode ?? defaultEncode;
  const app = new Hono();

  app.get("/health", (c) => c.json({ status: "ok" }));

  app.get("/v1/models", (c) =>
    c.json({
      object: "list",
      data: [{ id: "tts-1", object: "model", owned_by: "yamabiko" }],
    }),
  );

  app.post("/v1/audio/speech", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return invalid(c, "リクエストの本文が JSON ではない", null);
    }
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      return invalid(c, "リクエストの本文が JSON オブジェクトではない", null);
    }
    const req = body as Record<string, unknown>;

    const input = req.input;
    if (typeof input !== "string" || input === "") {
      return invalid(c, "input は空でない文字列にする", "input");
    }
    if (input.length > maxInputLength) {
      return invalid(c, `input は ${maxInputLength} 文字以下にする`, "input");
    }

    const speed = req.speed ?? 1;
    if (
      typeof speed !== "number" ||
      !Number.isFinite(speed) ||
      speed < minSpeed ||
      speed > maxSpeed
    ) {
      return invalid(
        c,
        `speed は ${minSpeed} 以上 ${maxSpeed} 以下の数値にする`,
        "speed",
      );
    }

    const format = req.response_format ?? "mp3";
    if (!isFormat(format)) {
      return invalid(
        c,
        `response_format は ${formats.join("・")} のいずれかにする`,
        "response_format",
      );
    }

    const streamFormat = req.stream_format ?? "audio";
    if (streamFormat !== "audio") {
      return invalid(
        c,
        "stream_format は audio だけに対応している (sse には対応していない)",
        "stream_format",
      );
    }

    // 文字列と非負の整数以外は、当たらない指定として既定の話者にする。
    let voice: string | undefined;
    if (typeof req.voice === "object" && req.voice !== null) {
      voice = voiceId((req.voice as { id?: unknown }).id);
    } else {
      voice = voiceId(req.voice);
    }

    let wav: Uint8Array<ArrayBuffer>;
    try {
      const speakers = await voicevox.speakers();
      const speaker = resolveVoice(voice, speakers, options.defaultVoice);
      wav = await voicevox.synthesize(input, speaker, speed);
    } catch (e) {
      if (e instanceof VoicevoxError) {
        console.error(e);
        return errorResponse(c, 502, "api_error", e.message);
      }
      throw e;
    }

    let audio: Uint8Array<ArrayBuffer>;
    try {
      audio = await encode(wav, format as Format);
    } catch (e) {
      console.error(e);
      return errorResponse(c, 500, "api_error", "音声の変換に失敗した");
    }

    return new Response(audio, {
      headers: { "Content-Type": contentTypes[format] },
    });
  });

  app.onError((e, c) => {
    console.error(e);
    return errorResponse(c, 500, "api_error", "内部エラー");
  });

  return app;
}
