# yamabiko

VOICEVOX (音声合成) と Whisper (音声認識) を動かす compose。`tts` は VOICEVOX を OpenAI の音声合成 API (`/v1/audio/speech`) の形で使えるようにする。

## tts

認証は持たない。ストリーミングはしない。

### エンドポイント

- `GET /health`: `{"status":"ok"}` を返す。
- `GET /v1/models`: `tts-1` の 1 件を返す。
- `POST /v1/audio/speech`: JSON を受け、音声を返す。

`POST /v1/audio/speech` のパラメータは次のとおり。

| 名前              | 説明                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------- |
| `input`           | 読み上げる文。必須。空でない文字列。4096 文字まで (UTF-16 のコード単位で数える)。             |
| `voice`           | 話者。文字列か `{"id": "..."}`。数値のスタイル ID も渡せる。省略できる。下記「voice」を参照。 |
| `speed`           | 速さ。既定は 1。0.25 以上 4.0 以下の数値。VOICEVOX の `speedScale` に入る。                   |
| `response_format` | 形式。既定は `mp3`。`mp3`・`opus`・`aac`・`flac`・`pcm`・`wav` のいずれか。                   |
| `stream_format`   | 省略・`null`・`audio` は受け付ける。`sse` を含むそれ以外は 400 を返す。                       |
| `model`           | 受け取って無視する。`instructions` も同じ。                                                   |

不正な入力は 400、VOICEVOX の失敗は 502、変換の失敗は 500 を返す。本文は OpenAI と同じ `{"error": {"message", "type", "param", "code"}}` の形である。

### voice

次の順で解決し、最初に当たったものを使う。

1. 数字だけで、VOICEVOX のスタイル ID にある値 (例: `3`)。非負の整数の数値 (`3`) も同じに扱う。
2. `話者名:スタイル名` (例: `ずんだもん:あまあま`)。
3. `話者名` (例: `ずんだもん`)。その話者の先頭のスタイルを使う。
4. どれにも当たらない、または省略: `TTS_DEFAULT_VOICE` の話者。

歌唱用のスタイルは対象にしない。話者の一覧は 5 分ごとに VOICEVOX から取り直す。

### 形式

`wav` は VOICEVOX の出力 (24000 Hz、mono、16 bit) をそのまま返す。ほかは ffmpeg で変換する。`pcm` は符号付き 16 bit リトルエンディアン、24000 Hz、mono の生データである。opus は 48000 Hz で出る (libopus が 24000 Hz の入力を 48000 Hz に直す)。ほかの形式は 24000 Hz・mono。

出力がパイプのため、mp3 には Xing ヘッダが付かず、flac の STREAMINFO に総サンプル数が入らない。再生はできるが、プレーヤによっては長さを表示できず、シークが不正確になる。

### 環境変数

| 名前                | 既定                    | 説明                                                               |
| ------------------- | ----------------------- | ------------------------------------------------------------------ |
| `VOICEVOX_URL`      | `http://voicevox:50021` | VOICEVOX ENGINE の URL。compose では固定している。                 |
| `TTS_DEFAULT_VOICE` | `3`                     | 既定の話者。VOICEVOX のスタイル ID。                               |
| `PORT`              | `8000`                  | コンテナの中の待ち受けポート。                                     |
| `TTS_PORT`          | `50022`                 | ホスト側の公開ポート。compose だけが読む。127.0.0.1 に bind する。 |

### 例

```sh
curl -sS http://127.0.0.1:50022/v1/audio/speech \
  -H 'Content-Type: application/json' \
  -d '{"input": "こんにちは", "voice": "ずんだもん"}' \
  -o speech.mp3
```
