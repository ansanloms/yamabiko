FROM docker.io/node:26.14.0-trixie-slim

# ffmpeg: 合成した wav を mp3・opus・aac・flac・pcm に変換する (src/encode.ts)。
# apt のパッケージの版は固定しない。Debian のミラーは古い版を消すので、固定すると build が壊れる。
# hadolint ignore=DL3008
RUN <<EOF
	set -e
	apt-get update
	apt-get install -y --no-install-recommends ffmpeg
	apt-get clean
	rm -rf /var/lib/apt/lists/*
EOF

WORKDIR /app

# 依存の層を cache に乗せるため、src より先に依存の定義だけを置く。
# .npmrc の ignore-scripts と min-release-age を npm ci にも効かせる。
COPY package.json package-lock.json .npmrc ./

RUN <<EOF
	set -e
	npm ci --omit=dev
	npm cache clean --force
EOF

COPY src ./src

# node ユーザ (uid・gid 1000)。
USER 1000:1000

CMD ["node", "src/main.ts"]
