#!/usr/bin/env bash
# build.sh - 웹 게임을 release/index.html 한 파일로 만든다. 실제 일은 src/webgame/build.sh 가 한다.
#   ./build.sh          검사하고 묶는다
#   ./build.sh --test   단위 시험까지 통과해야 묶는다
# 안드로이드 앱은 build-android.sh 로 만든다.
exec bash "$(dirname "${BASH_SOURCE[0]}")/src/webgame/build.sh" "$@"
