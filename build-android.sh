#!/usr/bin/env bash
# build-android.sh - 웹 게임 최신본을 앱에 넣고 빌드해, 결과물을 output/ 에 모은다.
#   ./build-android.sh             디버그 APK
#   ./build-android.sh --release   스토어용 AAB (서명 전)
#   ./build-android.sh --all       둘 다          (다른 옵션은 --help)
command -v node >/dev/null || { echo "Node.js 가 필요합니다: https://nodejs.org" >&2; exit 1; }
exec node "$(dirname "${BASH_SOURCE[0]}")/src/cardgame/build-android.cjs" "$@"
