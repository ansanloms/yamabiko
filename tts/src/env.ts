/** 環境変数の値を非負の整数として読む。未設定なら fallback。数字だけでなければ例外にする。 */
export function parseUint(
  name: string,
  value: string | undefined,
  fallback: string,
): number {
  const raw = value ?? fallback;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${name} は数字だけにする: ${JSON.stringify(raw)}`);
  }
  return Number(raw);
}
