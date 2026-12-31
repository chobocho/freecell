#!/usr/bin/env bash
# sync_html.sh - 저장소를 원격의 최신본으로 맞추고, 웹 게임을 build.sh 로 만들어 앱의 assets/index.html 에 넣는다.
# 앱을 빌드하면 그레이들이 저절로 부른다(app/build.gradle 의 syncGame. 받는 일은 settings.gradle 이 먼저 한다). 혼자 돌려도 된다.
#   NO_PULL=1   받지 않고 이 PC 의 소스 그대로 만든다 (푸시하기 전에 시험할 때, 인터넷이 없을 때)
#   NO_TEST=1   웹 게임의 단위 시험을 건너뛴다
set -euo pipefail

# 도는 도중에 git 이 이 파일을 바꿀 수 있으므로, 함수로 묶어 끝까지 읽은 다음 시작한다.
main() {
  cd "$(dirname "${BASH_SOURCE[0]}")"
  local root web=../webgame dst=app/src/main/assets/index.html
  root="$(cd ../.. && pwd)"
  if [ -z "${NO_PULL:-}" ]; then
    # 갈라졌거나 고치던 파일과 겹치면 아무것도 바꾸지 않고 실패한다. 암호를 물으며 멈춰 있지도 않는다.
    GIT_TERMINAL_PROMPT=0 git pull --ff-only || {
      echo "[sync] git pull 실패: 받지 않고 만들려면 NO_PULL=1" >&2; exit 1; }
  fi
  if [ -n "${NO_TEST:-}" ]; then bash "$web/build.sh"; else bash "$web/build.sh" --test; fi
  mkdir -p "$(dirname "$dst")"
  cmp -s "$root/release/index.html" "$dst" || cp "$root/release/index.html" "$dst"
  echo "[sync] freecell $(node -p "require('$web/package.json').version") ($(git rev-parse --short HEAD)) -> $dst"
}
main; exit
