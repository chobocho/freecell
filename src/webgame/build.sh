#!/usr/bin/env bash
# build.sh - 저장소 뿌리에 release/index.html 을 만든다. 이 파일 하나만 있으면 인터넷 없이도 게임이 된다.
#
#   ./build.sh          검사하고 묶는다
#   ./build.sh --test   단위 시험까지 통과해야 묶는다
#
# 도구(TypeScript, esbuild)의 판은 package-lock.json 에 못박혀 있다: 언제 빌드해도 같은 결과가 나온다.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
OUT="$(cd ../.. && pwd)/release/index.html"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

command -v node >/dev/null || { echo "Node.js 가 필요합니다: https://nodejs.org" >&2; exit 1; }
# 처음이거나 도구의 판이 바뀌었으면 다시 받는다.
if [ ! -x node_modules/.bin/esbuild ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  echo "[준비] 빌드 도구 설치 (npm ci)"
  npm ci --no-fund --no-audit
fi

echo "[1/3] 타입 검사와 dist/ 만들기 (tsc)"
node_modules/.bin/tsc -p tsconfig.json
if [ "${1:-}" = "--test" ]; then
  echo "      단위 시험"
  node --test tests/*.test.mjs
fi

echo "[2/3] 스크립트 묶기 (esbuild)"
node_modules/.bin/esbuild src/main.ts --bundle --minify --format=iife --target=es2020 --charset=utf8 --legal-comments=none --log-level=warning --outfile="$TMP/game.js"

echo "[3/3] 파일 하나로 합치기"
# 다 만든 다음에 옮긴다: 도중에 실패하면 전에 만든 release/index.html 이 그대로 남는다.
node tools/pack-release.cjs "$TMP/game.js" "$TMP/index.html"
mkdir -p "$(dirname "$OUT")"
mv "$TMP/index.html" "$OUT"
echo "완료: $OUT"
