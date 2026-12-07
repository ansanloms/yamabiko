import { spawn } from "node:child_process";

export const formats = ["mp3", "opus", "aac", "flac", "pcm", "wav"] as const;

export type Format = (typeof formats)[number];

export function isFormat(value: unknown): value is Format {
  return formats.some((f) => f === value);
}

export const contentTypes: Record<Format, string> = {
  mp3: "audio/mpeg",
  opus: "audio/ogg",
  aac: "audio/aac",
  flac: "audio/flac",
  pcm: "audio/pcm",
  wav: "audio/wav",
};

const preamble = [
  "-hide_banner",
  "-loglevel",
  "error",
  "-f",
  "wav",
  "-i",
  "pipe:0",
  "-vn",
];

/** wav は変換せずに返すので、ここには無い。 */
const ffmpegArgs: Record<Exclude<Format, "wav">, string[]> = {
  mp3: ["-c:a", "libmp3lame", "-b:a", "128k", "-f", "mp3", "pipe:1"],
  opus: ["-c:a", "libopus", "-b:a", "64k", "-f", "ogg", "pipe:1"],
  aac: ["-c:a", "aac", "-b:a", "128k", "-f", "adts", "pipe:1"],
  flac: ["-c:a", "flac", "-f", "flac", "pipe:1"],
  pcm: [
    "-f",
    "s16le",
    "-c:a",
    "pcm_s16le",
    "-ar",
    "24000",
    "-ac",
    "1",
    "pipe:1",
  ],
};

export type Encode = (
  wav: Uint8Array<ArrayBuffer>,
  format: Format,
) => Promise<Uint8Array<ArrayBuffer>>;

const defaultTimeoutMs = 60_000;

/**
 * command に wav を渡して標準出力を集める。timeoutMs を超えたら SIGKILL して reject する。
 * 失敗は reject する。
 */
export function runProcess(
  command: string,
  args: string[],
  wav: Uint8Array<ArrayBuffer>,
  timeoutMs: number = defaultTimeoutMs,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      settle(() => {
        child.kill("SIGKILL");
        reject(new Error(`${command} timed out after ${timeoutMs} ms`));
      });
    }, timeoutMs);
    // 起動失敗 (ffmpeg が無い等) は error だけが届き、close は来ない。
    child.once("error", (e) => settle(() => reject(e)));
    // ffmpeg が先に終わると stdin への書き込みが EPIPE になる。
    // 失敗は終了コードで判定するので、ここでは握る。
    child.stdin.on("error", () => {});
    // 溜めずに読み続けないと、出力が pipe の上限を超えたところで ffmpeg が止まる。
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.once("close", (code, signal) => {
      settle(() => {
        if (code === 0) {
          resolve(Buffer.concat(out));
          return;
        }
        const detail = Buffer.concat(err).toString("utf8").trim();
        reject(
          new Error(`${command} failed (code=${code ?? signal}): ${detail}`),
        );
      });
    });
    child.stdin.end(wav);
  });
}

/** wav を ffmpeg で format に変換する。失敗は reject する。 */
export const encode: Encode = (wav, format) => {
  if (format === "wav") {
    return Promise.resolve(wav);
  }
  return runProcess("ffmpeg", [...preamble, ...ffmpegArgs[format]], wav);
};
