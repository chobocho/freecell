/**
 * splash.ts - 시작 로고를 걷는 일. (띄우는 일은 index.html 과 CSS 가 한다: 게임의 스크립트를 다 읽기 전에 보여야 하므로)
 *
 * 로고는 "머무는 시간이 끝났거나 눌러서 넘겼을 때" 와 "게임이 준비되었을 때" 가운데 늦은 쪽에 걷힌다.
 * 그래서 느린 기기에서도 아직 눌리지 않는 시작 화면이 드러나지 않는다.
 */

/** 사라지는 데 걸리는 시간(ms). style.css 의 #splash 와 같다. */
const OUT_MS = 250;

export interface Splash {
  /** 로고가 화면을 덮고 있는가 */
  readonly up: boolean;
  /** 눌러서 넘긴다. */
  skip: () => void;
}

/** @param ready 게임이 준비되면 끝나는 약속. 실패로 끝나도 로고는 걷는다. */
export function runSplash(ready: Promise<unknown>): Splash {
  const el = document.getElementById('splash');
  let up = !!el, skip = (): void => {};
  if (el) {
    const img = el.querySelector('img');
    const enough = new Promise<void>(ok => {
      skip = ok;
      // 머무는 시간은 CSS 애니메이션의 길이다. 스크립트를 늦게 읽어 이미 끝났으면 finished 도 이미 끝나 있다.
      const shown = img?.getAnimations?.()[0];
      if (!shown || (img.complete && !img.naturalWidth)) ok();                 // 그림을 못 읽었거나 옛 브라우저다
      else shown.finished.then(() => ok(), () => ok());
      img?.addEventListener('error', () => ok());
    });
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.altKey || e.metaKey || /^F([2-9]|1\d)$/.test(e.key)) return;     // 브라우저의 글쇠(새로 고침 따위)
      e.preventDefault();
      e.stopImmediatePropagation();                                            // 덮여 있는 화면이 그 글쇠를 받지 않게
      skip();
    };
    // pointerdown 이 아니라 click 에서 넘긴다: 누르자마자 걷으면 뒤따르는 click 이 밑에 있던 단추를 누른다.
    el.addEventListener('click', () => skip());
    window.addEventListener('keydown', onKey, true);
    void Promise.all([enough, ready.catch(() => {})]).then(() => {
      up = false;
      window.removeEventListener('keydown', onKey, true);
      el.classList.add('out');                                                 // 옅어지는 동안에도 누름은 로고가 받는다
      window.setTimeout(() => el.remove(), OUT_MS);
    });
  }
  return { get up() { return up; }, skip: () => skip() };
}
