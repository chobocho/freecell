# FreeCell Web

Android FreeCell 게임을 HTML5 Canvas + TypeScript로 포팅한 웹 버전입니다.

## 스크린샷

> `index.html`을 브라우저에서 열어 바로 실행할 수 있습니다.

## 특징

- **MS FreeCell 호환 RNG** — 게임 번호 1~32000으로 MS FreeCell과 동일한 배치 재현
- **난이도 선택 (하/중/상)** — 게임 번호 1~32000을 솔버로 미리 풀어 헤맨 정도로 3등분. 새 게임 창에서 난이도를 고르고 번호를 비워두면 그 난이도의 판이 나옴
- **중복 없는 랜덤 게임** — 번호를 비워두면 15비트 LFSR 순서로 번호를 골라, 한 바퀴(1~32000) 동안 같은 판이 다시 나오지 않음 (풀 수 없는 #11982 제외)
- **반응형 레이아웃** — Galaxy Z Fold 7 접힘(≈360px)부터 데스크톱까지 대응
- **멀티 입력** — 마우스 드래그앤드롭 / 터치 드래그앤드롭 / 키보드 전용 플레이. 카드는 손가락이 아니라 카드가 겹친 자리에 놓임
- **손맛** — 카드가 날아가 놓이고, 올릴 때 튀는 빛과 소리, 무늬 하나를 다 올리면 큰 효과. 이펙트·진동은 설정에서 끔
- **시작 로고** — 켤 때 약 2초. 밑에 버전이 보임. 아무 데나 누르거나 글쇠를 누르면 넘어감. 설정에서 끌 수 있음
- **꾸미기** — 카드 앞면 3가지(큰 숫자 / 그림 / 클래식), 배경 2가지(초록 / 파란 펠트)
- **말풍선 도움말** — 지희가 묻고 보희가 답하는 11쪽(마지막은 개인정보처리방침). 적힌 수와 ○/✕ 예시는 시험이 진짜 규칙과 견줌
- **뒤로 가기** — 열린 창부터 닫고, 닫을 것이 없으면 나갈지 물음. 앱에서는 묻는 중에 한 번 더 누르면 종료
- **저절로 일시정지** — 다른 앱이나 탭으로 가거나 화면을 끄면 멈추고, 돌아와서 "계속하기"를 누르면 이어짐
- **통계** — 시작 화면과 설정에서 봄. 난이도마다 둔 판, 승, 승률, 최고 시간, 최소 이동과 연승. 포기하거나 두던 판을 버리면 진 판이고, 한 수도 두지 않은 판과 "다시 하기"는 세지 않음. 기기에만 저장하며 지울 수 있음
- **자동저장** — IndexedDB에 게임 상태 자동 저장, 다음 방문 시 이어하기
- **효과음과 음악** — 고스톱과 원카드의 소리. 음악은 처음에 꺼져 있음
- **끝의 연출** — 이기면 카드 분수 → 고리 → 폭발, 포기하면 판이 아래에서부터 타들어 감. 누르면 건너뜀
- **외부 라이브러리 없음** — 런타임에 인터넷 연결 불필요

## 실행 방법

### 릴리스 빌드 (단일 HTML 파일)

저장소의 뿌리에서:

```bash
./build.sh            # Windows: src\webgame\build.bat
./build.sh --test     # 단위 시험까지 통과해야 묶음
```

뿌리의 `release/index.html` 하나(약 3.3MB)에 JS·CSS·그림·소리·글꼴을 모두 넣습니다. 이 파일만 있으면 인터넷 없이 브라우저에서 바로 열립니다.
도구(TypeScript, esbuild)의 판은 `package-lock.json`에 못박혀 있고, 처음 한 번 `npm ci`로 받습니다. Node.js가 필요합니다.

### 안드로이드 앱

저장소의 뿌리에서:

```bash
./build-android.sh             # 디버그 APK
./build-android.sh --release   # 스토어용 AAB (서명 전. 버전 코드가 1 오름)
./build-android.sh --all       # 둘 다        (Windows: build-android.bat)
```

앱을 빌드하면 그레이들이 `git pull --ff-only` → `build.sh --test` → `src/cardgame/app/src/main/assets/index.html`에 넣기를 먼저 합니다. 이 `index.html`은 빌드할 때마다 만들어지므로 커밋하지 않습니다. 안드로이드 스튜디오나 `gradlew`로 바로 빌드해도 같습니다.
받기나 시험에 실패하면 옛 게임이 든 앱을 만들지 않고 멈춥니다. 원격과 갈라졌거나 고치던 파일이 겹칠 때도 그렇습니다. Windows에서는 Git for Windows의 bash가 필요합니다.

| 그레이들 | build-android | 하는 일 |
|---|---|---|
| `-PnoPull` | `--no-pull` | 받지 않고 이 PC의 소스 그대로 만듦 (푸시하기 전, 인터넷이 없을 때) |
| `-PnoTest` | `--no-test` | 웹 게임의 단위 시험을 건너뜀 |
| `-PnoSync` | `--no-web` | 지금 앱에 들어 있는 게임을 그대로 씀 |

스크립트는 빌드한 다음 결과물을 `output/`에 모읍니다.
버전 코드는 `bundleRelease`나 `assembleRelease`가 성공할 때만 1 오릅니다. 그때 바뀐 `src/cardgame/app/versioninfo.properties`는 커밋합니다. 평소의 빌드 횟수는 커밋하지 않는 `buildcount.properties`에 셉니다.
가져오기 전에 APK·AAB 안의 게임이 방금 만든 것과 같은지 확인합니다. JDK 17~21과 안드로이드 SDK(platform 37.1, build-tools 37.0.0)가 필요합니다.
JDK는 `JAVA_HOME`과 안드로이드 스튜디오의 것에서, SDK는 `local.properties`와 `ANDROID_HOME`에서 찾습니다. 서명 키는 다루지 않습니다.
AAB 빌드가 `lintVitalRelease`의 `MainActivity must extend android.app.Activity`에서 멈추면 코드가 아니라 SDK와 린트가 어긋난 것입니다. `--no-lint`로 건너뜁니다.

### 에셋

`asset/`의 그림·소리·글꼴은 [gamemaker](https://github.com/chobocho/gamemaker)에서 왔습니다. 그쪽이 바뀌면 `tools/sync-assets.sh`로 다시 가져옵니다.

### 테스트

```bash
npm ci && npx tsc && node --test tests/*.test.mjs   # 단위 시험
node tests/e2e/run.cjs [찍을 폴더]                    # 진짜 브라우저로 두어 이기기 (Playwright 필요)
node tests/e2e/logo.cjs                               # 시작 로고
node tests/e2e/pause.cjs                              # 멈춘 동안 판 흐리기, 가려지면 일시정지
node tests/e2e/stats.cjs                              # 통계: 무엇을 한 판으로 세는가, 열고 돌아가기, 지우기
node tests/e2e/shots.cjs <찍을 폴더>                  # 화면 크기 11가지 찍기
node tests/e2e/back.cjs                              # 뒤로 가기 (Xvfb, xdotool 필요)
```

브라우저 시험은 `release/index.html`을 열므로 먼저 빌드해야 합니다.

### 플레이

`index.html`을 로컬 서버 또는 브라우저에서 직접 열어 실행합니다.

```bash
# 예시: Python 간이 서버
python3 -m http.server 8080
```

## 조작법

### 마우스 / 터치

| 동작 | 기능 |
|------|------|
| 드래그 앤 드롭 | 카드 이동 |
| 더블클릭 / 더블탭 | Foundation으로 자동 이동 |
| 설정(톱니) → 이 판 포기 | 현재 판 포기 → 결과 창에서 같은 판 다시 하기 / 새 게임 |

### 키보드

| 키 | 동작 |
|----|------|
| `Q` `W` `E` `R` | Foundation 1–4 선택 |
| `U` `I` `O` `P` | FreeCell 1–4 선택 |
| `1`–`8` | Tableau 1–8 선택 (숫자 키패드 가능) |
| `Enter` | 선택하거나 끌고 있는 카드 → Foundation 자동 이동 |
| `Z` | 되돌리기 (Undo) |
| `A` | 자동 올리기 (올릴 수 있는 카드를 모두 Foundation으로) |
| `N` | 새 게임 |
| `Space` / `Esc` | 일시정지 / 재개 (시계가 멈춘 동안에는 판이 흐려짐) |
| `Ctrl` (누르는 중) | 키 배치 힌트 오버레이 표시 |
| `F1` | 도움말 |

> 단축키는 물리 키 위치로 인식하므로 한글 입력 상태에서도 그대로 동작합니다.
>
> 키를 한 번 누르면 소스 선택(황금 테두리), 다른 키를 누르면 해당 슬롯으로 이동

## 게임 규칙

- **Tableau**: 교대 색상 + 내림차순으로 쌓기
- **FreeCell**: 카드 1장 임시 보관 (4칸)
- **Foundation**: 같은 무늬 A→K 순서로 완성
- 4개 Foundation을 모두 완성하면 승리

## 프로젝트 구조

```
webgame/
├── src/              # TypeScript 소스
│   ├── card.ts       # Card, Figure, CardNumber, Color
│   ├── deck.ts       # Deck 추상 클래스 및 4가지 구현
│   ├── dom.ts        # 필수 DOM 요소 조회 (없으면 id 를 알려주는 오류)
│   ├── freecell.ts   # 게임 로직 (상태 머신, 이동 규칙)
│   ├── input.ts      # 마우스/터치/키보드 입력 처리
│   ├── lfsr.ts       # 랜덤 새 게임용 LFSR 게임 번호 순환
│   ├── difficulty.ts # 난이도(하/중/상) 조회, 난이도별 게임 번호 선택
│   ├── levels.ts     # 게임 번호별 난이도 표 (자동 생성)
│   ├── solver.ts     # FreeCell 솔버 (난이도 표 생성용, 릴리스에 미포함)
│   ├── layout.ts     # 카드 자리와 크기 계산
│   ├── renderer.ts   # Canvas 2D 렌더링과 연출
│   ├── endings.ts    # 끝의 연출: 승리(분수), 포기(불), 다시 하기(걷기)
│   ├── suits.ts      # 네 무늬의 도형
│   ├── cardart.ts    # 카드 앞면 (그림을 카드 크기로 미리 줄여 둠)
│   ├── flights.ts / feel.ts  # 날아가는 카드, 손맛의 값
│   ├── sound.ts      # 효과음과 음악
│   ├── ui.ts         # 창, 설정, 말풍선
│   ├── help.ts       # 도움말의 글과 예시
│   ├── gamenumber.ts # 게임 번호 칸 읽기
│   ├── settings.ts / theme.ts / assets.ts  # 설정 저장, 꾸미기 목록, 에셋 읽기
│   ├── stats.ts      # 통계: 세는 규칙과 저장
│   ├── leave.ts      # 뒤로 가기와 나가기
│   ├── splash.ts     # 시작 로고 걷기
│   ├── storage.ts    # IndexedDB 자동저장
│   └── main.ts       # GameController (통합)
├── scripts/
│   ├── gen-levels.mjs  # 난이도 표 생성 (tsc && node scripts/gen-levels.mjs)
│   └── gen-icon.py     # 파비콘과 안드로이드 앱 아이콘 생성, 원화는 icon-src.jpg (python scripts/gen-icon.py)
├── asset/            # 그림, 소리, 글꼴
├── dist/             # 컴파일된 JS (tsc 출력)
├── css/style.css
├── img/              # 파비콘 icon.png, 예전 카드 이미지 (클래식 앞면의 원본)
├── index.html
├── build.sh / build.bat  # 릴리스 빌드 (tsc → esbuild → pack-release.cjs)
├── tools/            # pack-release.cjs (한 파일로 조립), sync-assets.sh (에셋 가져오기)
├── tests/            # Node.js 유닛 테스트 (275개, node --test)와 e2e/ (진짜 브라우저)
│   ├── helpers.mjs         # 공용 도우미 (suite/test/assert, 가짜 입력 환경)
│   ├── deck.test.mjs       # 카드, 덱
│   ├── game.test.mjs       # 게임 규칙 (이동, 되돌리기, 승리, 자동 이동)
│   ├── game-number.test.mjs  # 게임 번호 배치, 같은 판 다시 하기, 포기
│   ├── game-save.test.mjs  # 저장 / 복원
│   ├── input.test.mjs      # 키보드 / 터치 입력
│   ├── renderer.test.mjs   # 끝의 연출, 연출의 속도
│   ├── main.test.mjs       # 게임 컨트롤러 (다시 하기 이펙트, 버튼 상태, 경과 시간, 되돌리기)
│   ├── ui-modules.test.mjs # 배치, 설정, 도움말, 번호 칸, 끌기
│   ├── fakedom.mjs         # main.test 가 쓰는 가짜 DOM
│   ├── sound.test.mjs      # 사운드 초기화 / 재생
│   ├── dom.test.mjs        # 필수 DOM 요소 조회
│   ├── lfsr.test.mjs       # 게임 번호 순환
│   ├── solver.test.mjs     # 솔버
│   ├── difficulty.test.mjs # 난이도 표
│   ├── storage.test.mjs    # IndexedDB 저장소
│   ├── stats.test.mjs      # 통계
│   └── build.test.mjs      # 릴리스 빌드 조립
├── tsconfig.json
├── history.md        # 개발 이력
├── history_*.md      # 이전 개발 이력 (history.md 가 30KB 를 넘으면 백업)
└── Todo.md           # 요구사항 정의
```

## 기술 스택

- **언어**: TypeScript 5.x (strict 모드)
- **렌더링**: HTML5 Canvas 2D API
- **저장**: IndexedDB
- **사운드**: Web Audio API (WAV, MP3)
- **빌드**: tsc (개발) / tsc + esbuild (릴리스 단일 파일, 빌드 시에만 사용)
- **테스트**: Node.js 내장 테스트 러너 (`node --test`, 외부 라이브러리 없음)
