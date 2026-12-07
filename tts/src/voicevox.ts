export type Style = { id: number; name: string };
export type Speaker = { name: string; styles: Style[] };

/** VOICEVOX への通信・応答の失敗。呼び出し側は 502 にする。 */
export class VoicevoxError extends Error {}

const speakersTtlMs = 5 * 60 * 1000;
const speakersTimeoutMs = 10_000;
const synthesisTimeoutMs = 60_000;

/** 歌唱用 (sing・singing_teacher・frame_decode) を除く。type が無いスタイルは話し声として扱う。 */
function isTalkStyle(style: { type?: unknown }): boolean {
  return (
    style.type === undefined ||
    style.type === "talk" ||
    style.type === "streaming_talk"
  );
}

function parseSpeakers(body: unknown): Speaker[] {
  if (!Array.isArray(body)) {
    throw new VoicevoxError("/speakers の応答が配列ではない");
  }
  const speakers: Speaker[] = [];
  for (const s of body) {
    if (typeof s?.name !== "string" || !Array.isArray(s.styles)) {
      continue;
    }
    const styles: Style[] = [];
    for (const st of s.styles) {
      if (
        typeof st?.id === "number" &&
        typeof st.name === "string" &&
        isTalkStyle(st)
      ) {
        styles.push({ id: st.id, name: st.name });
      }
    }
    if (styles.length > 0) {
      speakers.push({ name: s.name, styles });
    }
  }
  return speakers;
}

export type VoicevoxOptions = {
  url: string;
  fetchFn?: typeof fetch;
  now?: () => number;
};

export function createVoicevox(options: VoicevoxOptions) {
  const base = options.url.replace(/\/+$/, "");
  const fetchFn = options.fetchFn ?? fetch;
  const now = options.now ?? Date.now;
  let cache: { speakers: Speaker[]; at: number } | undefined;

  async function call(
    path: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    let res: Response;
    try {
      res = await fetchFn(`${base}${path}`, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      throw new VoicevoxError(`VOICEVOX に接続できない: ${path}`, { cause: e });
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new VoicevoxError(`VOICEVOX が ${res.status} を返した: ${path}`);
    }
    return res;
  }

  async function speakers(): Promise<Speaker[]> {
    if (cache !== undefined && now() - cache.at < speakersTtlMs) {
      return cache.speakers;
    }
    const res = await call("/speakers", { method: "GET" }, speakersTimeoutMs);
    let body: unknown;
    try {
      body = await res.json();
    } catch (e) {
      throw new VoicevoxError("/speakers の応答が JSON ではない", { cause: e });
    }
    const parsed = parseSpeakers(body);
    cache = { speakers: parsed, at: now() };
    return parsed;
  }

  /** text を speaker のスタイルで読み上げた wav を返す。 */
  async function synthesize(
    text: string,
    speaker: number,
    speed: number,
  ): Promise<Uint8Array<ArrayBuffer>> {
    const query = new URLSearchParams({ text, speaker: String(speaker) });
    const queryRes = await call(
      `/audio_query?${query}`,
      { method: "POST" },
      synthesisTimeoutMs,
    );
    let audioQuery: Record<string, unknown>;
    try {
      audioQuery = (await queryRes.json()) as Record<string, unknown>;
    } catch (e) {
      throw new VoicevoxError("/audio_query の応答が JSON ではない", {
        cause: e,
      });
    }
    audioQuery.speedScale = speed;
    const res = await call(
      `/synthesis?${new URLSearchParams({ speaker: String(speaker) })}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(audioQuery),
      },
      synthesisTimeoutMs,
    );
    try {
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      throw new VoicevoxError("/synthesis の本文を読めない", { cause: e });
    }
  }

  return { speakers, synthesize };
}

export type Voicevox = ReturnType<typeof createVoicevox>;
