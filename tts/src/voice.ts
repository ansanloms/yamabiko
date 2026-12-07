import type { Speaker } from "./voicevox.ts";

/**
 * voice の指定をスタイル ID に解決する。順序は次のとおり。
 * 1. 数字だけで、speakers にあるスタイル ID。
 * 2. `話者名:スタイル名`。
 * 3. `話者名` (その話者の先頭のスタイル)。
 * 4. どれにも当たらない、または省略: defaultVoice。
 */
export function resolveVoice(
  voice: string | undefined,
  speakers: Speaker[],
  defaultVoice: number,
): number {
  if (voice === undefined || voice === "") {
    return defaultVoice;
  }

  if (/^\d+$/.test(voice)) {
    const id = Number(voice);
    if (speakers.some((s) => s.styles.some((st) => st.id === id))) {
      return id;
    }
  }

  const sep = voice.indexOf(":");
  if (sep >= 0) {
    const speakerName = voice.slice(0, sep);
    const styleName = voice.slice(sep + 1);
    const style = speakers
      .find((s) => s.name === speakerName)
      ?.styles.find((st) => st.name === styleName);
    if (style !== undefined) {
      return style.id;
    }
  }

  const first = speakers.find((s) => s.name === voice)?.styles[0];
  if (first !== undefined) {
    return first.id;
  }

  return defaultVoice;
}
