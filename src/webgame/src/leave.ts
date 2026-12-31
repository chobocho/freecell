/**
 * leave.ts - 브라우저의 뒤로가기 (원카드·타일런의 leave.ts 와 같은 방식).
 *
 * 페이지는 뒤로가기를 막을 수 없다. 대신 제 기록을 몇 칸 얹어 둔다:
 *
 *   [앞 페이지] ─ [0 바닥] ─ [1] ─ [2] ─ [3] ─ [4]  ← 여기
 *
 * 뒤로 가면 한 칸이 빠지고 popstate 가 온다. 페이지는 그대로이므로 창을 하나 닫거나 나갈지 묻는다.
 * 정말 나갈 때는 스스로 바닥 너머까지 간다. (안드로이드 자바의 OnBackPressedCallback 이 하는 일을 손으로 한 것이다.
 * beforeunload 는 글을 정할 수 없고 전화기에서는 자주 불리지 않아 쓰지 않는다.)
 *
 * 브라우저는 사용자가 누르지 않았는데 쌓은 칸을 건너뛴다(사람을 가두는 페이지를 막으려고). 그래서
 *   (1) 칸은 누름 안에서만 쌓는다. popstate 에서 쌓으면 그다음 뒤로가기가 묻지 않고 나간다.
 *   (2) 여러 칸을 둔다. 손대지 않고 이어 누르면 칸이 떨어지고 나간다: 가두지 않는다.
 */
const DEPTH = 4;
/** 이만큼(ms) 지나도 그대로면 앞 페이지가 없는 것이다. */
const STUCK_MS = 400;

/** 몇째 칸인가. -1 은 우리 칸이 아니다(막 열렸거나 주소의 # 이 바뀌었다). */
function depthOf(state: unknown): number {
  const n = state && typeof state === 'object' ? (state as { guard?: unknown }).guard : -1;
  return typeof n === 'number' ? n : -1;
}

/** 안드로이드 앱이 페이지에 넣어 주는 통로(MainActivity.java). 브라우저에는 없다. 'exit' 는 앱을 닫아 달라는 말이다. */
interface AppBridge { postMessage(message: string): void }
const appBridge = (): AppBridge | undefined => (window as unknown as { FreecellApp?: AppBridge }).FreecellApp;
/** 안드로이드 앱 안에서 도는가 */
export const inApp = (): boolean => !!appBridge();

let at = -1;
/** 나가는 중: 지금 오는 popstate 는 사용자의 것이 아니다. */
let leaving = false;

/** 맨 위 칸까지 채운다. 새로 고쳐도 기록은 남으므로 지금 자리는 기록에서 읽는다. */
function fill(e: Event): void {
  // Esc 는 브라우저가 누른 것으로 치지 않고, 누르고 있는 글쇠의 되풀이는 새 누름이 아니다.
  if (e instanceof KeyboardEvent && (e.repeat || e.key === 'Escape')) return;
  leaving = false;
  try {
    at = depthOf(history.state);
    if (at < 0) history.replaceState({ guard: at = 0 }, '');
    while (at < DEPTH) { history.pushState({ guard: at + 1 }, ''); at++; }
  } catch { /* 기록을 쓸 수 없는 창: 뒤로가기는 브라우저가 하던 대로 한다 */ }
}

/**
 * onBack: 뒤로가기가 눌렸다. 한 단계 물러나거나 나갈지 묻는다.
 * 앱에서는 앱이 window.freecellBack() 을 부른다. 'done' 은 게임이 처리했으니 앱을 닫지 말라는 말이다. 기록은 쌓지 않는다.
 */
export function guardBack(onBack: () => void): void {
  (window as unknown as { freecellBack?: () => string }).freecellBack = () => { onBack(); return 'done'; };
  if (inApp()) return;
  // 가장 먼저 듣는다(capture). 손가락은 뗄 때 비로소 누른 것이 된다.
  for (const t of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(t, fill, true);
  at = depthOf(history.state);
  window.addEventListener('popstate', e => {
    const was = at, now = depthOf(e.state);
    if (now < 0) return;                                 // 주소의 # 이 바뀌었다
    at = now;
    if (!leaving && (was < 0 || now < was)) onBack();    // 앞으로 가기는 물러나는 것이 아니다
  });
}

/**
 * 정말 나간다. 앱 안에서는 앱에 닫아 달라고 한다: WebView 는 window.close() 로 닫히지 않는다.
 * 브라우저에서 앞 페이지가 없으면(새 탭, 홈 화면) 바닥에 멈추고 stuck 을 부른다: 한 번 더 뒤로 가면 닫힌다.
 */
export function leavePage(stuck: () => void): void {
  const app = appBridge();
  if (app) { app.postMessage('exit'); return; }
  // 단추의 누름이 끝난 다음에 한다. 바로 하면 뒤따르는 click 이 칸을 다시 채운다.
  window.setTimeout(() => {
    leaving = true;
    history.go(-(Math.max(0, depthOf(history.state)) + 1));
    window.setTimeout(() => {
      if (!leaving || document.hidden) return;           // 그 사이에 다시 눌렀다: 계속 놀고 있다
      const rest = depthOf(history.state);
      if (rest > 0) history.go(-rest);
      window.close();                                    // 스크립트가 연 창만 닫힌다
      stuck();
    }, STUCK_MS);
  }, 60);
}
