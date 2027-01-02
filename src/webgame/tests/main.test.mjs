// 게임 컨트롤러 (main.ts) — 다시 하기 이펙트 중의 입력 처리
// 가짜 DOM / 타이머 / 화면 갱신으로 실제 GameController 를 구동한다.
import { suite, test, assert, assertEqual } from './helpers.mjs';
import { calcLayout } from '../dist/renderer.js';
import { el, heard, install } from './fakedom.mjs';

// ─── 가짜 타이머 (직접 시간을 진행시킨다) ────────────────────────────────────

let now = 1_000_000;
let nextId = 1;
const timers = new Map();
const addTimer = (fn, delay, repeat) => {
  const id = nextId++;
  timers.set(id, { fn, delay: delay ?? 0, repeat, at: now + (delay ?? 0) });
  return id;
};
const delTimer = (id) => { timers.delete(id); };
globalThis.setTimeout    = (fn, d) => addTimer(fn, d, false);
globalThis.setInterval   = (fn, d) => addTimer(fn, d, true);
globalThis.clearTimeout  = delTimer;
globalThis.clearInterval = delTimer;
Date.now = () => now;
performance.now = () => now;

/** 시간을 ms 만큼 진행시키며 만료된 타이머를 실행 */
function advance(ms) {
  const end = now + ms;
  for (;;) {
    let due = null, dueId = 0;
    for (const [id, t] of timers) {
      if (t.at <= end && (due === null || t.at < due.at)) { due = t; dueId = id; }
    }
    if (!due) break;
    now = due.at;
    if (due.repeat) due.at += due.delay; else timers.delete(dueId);
    due.fn();
  }
  now = end;
}
/** 도는 게임 타이머(1초마다)의 수 */
const clocks = () => [...timers.values()].filter(t => t.repeat && t.delay === 1000).length;

const noop = () => {};
let frame = null;
globalThis.requestAnimationFrame = (fn) => { frame = fn; return 1; };
/** 화면을 n 프레임 그린다 (프레임당 50ms) */
function frames(n) {
  for (let i = 0; i < n; i++) { now += 50; const f = frame; frame = null; f?.(now); }
}

// 최소 기능 가짜 IndexedDB: 저장된 값은 saved 에서 바로 볼 수 있다
const saved = new Map();
const idbRequest = (run) => {
  const r = { result: undefined, error: null };
  queueMicrotask(() => { r.result = run(); r.onsuccess?.({ target: r }); });
  return r;
};
const idbStore = {
  put:    (v, k) => idbRequest(() => { saved.set(k, v); return k; }),
  get:    (k)    => idbRequest(() => saved.get(k)),
  delete: (k)    => idbRequest(() => { saved.delete(k); }),
};
const idb = {
  objectStoreNames: { contains: () => true },
  transaction: () => ({ objectStore: () => idbStore }),
};
globalThis.indexedDB = { open: () => idbRequest(() => idb) };
install();
console.warn = noop; // AudioContext 없음 경고

const tick = () => new Promise(r => setImmediate(r));
await import('../dist/main.js');
for (let i = 0; i < 5; i++) await tick(); // controller.start() 완료 대기

const panel = el('panel');
const open = () => !el('modal').classList.contains('hidden');
/** 떠 있는 창에서 글이 text 인 단추를 누른다 */
function press(text) {
  const b = open() && panel.querySelectorAll('button').find(x => x.textContent === text);
  if (!b) throw new Error(`단추가 없음: ${text} [${panel.textContent}]`);
  b.click();
}
/** 진행 중인 판을 버리고 number 번 판을 시작한다 */
function newGame(number) {
  el('btn-new').click();
  panel.querySelector('.number input').value = String(number);
  press('새 게임');
}
/** 키 입력 (물리 키 코드) */
const key = (code) => {
  for (const fn of heard.keydown ?? []) fn({
    code, key: '', ctrlKey: false, metaKey: false, altKey: false, target: null, preventDefault: noop,
  });
};
const restart = () => { el('btn-restart').click(); press('다시 하기'); };
const pause  = () => el('btn-pause').click();
const giveUp = () => { el('btn-settings').click(); press('이 판 포기'); press('포기'); };

// ─── 테스트 ──────────────────────────────────────────────────────────────────

suite('헤더 버튼 활성 상태');

const disabled = (id) => el(id).disabled;

test('시작 화면에서는 일시정지/다시 하기/되돌리기/올리기 버튼이 꺼져 있음', () => {
  assert(disabled('btn-pause'), '일시정지');
  assert(disabled('btn-restart'), '다시 하기');
  assert(disabled('btn-undo') && disabled('btn-auto-complete'), '되돌리기, 올리기');
});

suite('다시 하기 이펙트 중 입력');

test('게임을 시작하면 게임 타이머가 하나 돈다', () => {
  newGame(1);
  assert(!open(), '창이 닫힘');
  assertEqual(el('game-info').textContent.split(' ')[0], '#1');
  assertEqual(clocks(), 1, '게임 타이머');
  assert(!disabled('btn-pause') && !disabled('btn-restart'), '버튼 켜짐');
});

test('이펙트 중에는 버튼이 꺼지고, 다시 하기·새 게임·설정·글쇠가 창을 띄우지 않음', () => {
  key('Digit1'); key('KeyU');
  restart();
  assert(disabled('btn-pause') && disabled('btn-restart') && disabled('btn-undo'), '이펙트 중 버튼 꺼짐');
  el('btn-new').click(); el('btn-settings').click(); key('KeyN'); key('Space'); key('F1');
  assert(!open(), '창이 뜨지 않음');
  assertEqual(clocks(), 0, '보이지 않는 판의 타이머가 돌면 안 됨');
});

test('이펙트가 끝나면 같은 판을 한 번만 다시 시작함', () => {
  frames(200);       // 패배 이펙트 끝까지
  assertEqual(clocks(), 1, '게임 타이머 재개');
  assertEqual(el('moves-value').textContent, '0', '처음부터');
  assertEqual(el('game-info').textContent.split(' ')[0], '#1', '같은 판');
  assert(!disabled('btn-pause') && !disabled('btn-restart'), '버튼 다시 켜짐');
  key('Digit1'); key('KeyU');
  advance(20000);    // 연출의 상한이 지나도 다시 시작이 되풀이되지 않는다
  assertEqual(el('moves-value').textContent, '1');
});

test('화면 갱신이 멈춰 이펙트가 끝나지 않아도 4초 뒤에는 다시 시작', () => {
  restart();
  advance(3900);     // 화면은 한 프레임도 그리지 않음
  assertEqual(clocks(), 0, '아직 대기 중');
  advance(300);
  assertEqual(clocks(), 1, '게임 타이머 재개');
  assert(!disabled('btn-pause'), '버튼 다시 켜짐');
});

test('포기: 화면 갱신이 멈춰도 4초 뒤에 결과가 나오고, 같은 판을 확인 없이 다시 할 수 있음', () => {
  giveUp();
  assert(disabled('btn-pause') && disabled('btn-restart'), '포기한 판의 버튼은 꺼짐');
  advance(4100);
  assert(panel.querySelector('.result'), '결과 창');
  press('같은 판 다시 하기');
  assert(!open() && !disabled('btn-pause'), '다시 시작 후 일시정지 켜짐');
  assertEqual(el('game-info').textContent.split(' ')[0], '#1');
});

test('연출은 누르면 건너뛴다. 막 시작했을 때의 누름과 창이 떠 있을 때의 누름은 세지 않는다', () => {
  const tap = () => { el('game-canvas').fire('pointerdown'); el('game-canvas').fire('pointerup'); };
  const result = () => !!panel.querySelector('.result');
  const up = () => { for (const fn of heard.keyup ?? []) fn({ key: '' }); };
  giveUp();
  tap(); up();
  assert(!open(), '포기를 누른 손가락이 끊지 않는다');
  advance(500);
  up(); assert(!open(), '연출 전에 누르고 있던 글쇠를 떼는 것은 세지 않는다');
  el('btn-exit').click(); tap(); assert(!result(), '나갈지 묻는 동안');
  press('계속하기');
  tap(); assert(result(), '판을 누르면 결과로');
  press('같은 판 다시 하기');
  giveUp(); advance(500);
  key('Space'); assert(!open(), '누를 때는 아직'); up(); assert(result(), '떼면 결과로');
  press('같은 판 다시 하기');
  restart(); advance(500); tap();
  assert(!open() && clocks() === 1, '다시 하기도 건너뛴다');
});

test('결과 창에서 난이도나 번호 고르기를 그만두면 결과로 돌아옴', () => {
  giveUp(); frames(200);
  press('난이도나 번호 고르기'); press('닫기');
  assert(panel.querySelector('.result'), '결과로 돌아옴');
  press('난이도나 번호 고르기');
  panel.querySelector('.number input').value = '2';
  press('새 게임');
  assertEqual(el('game-info').textContent.split(' ')[0], '#2');
});

test('일시정지/재개가 정상 동작', () => {
  pause();
  assertEqual(clocks(), 0, '일시정지');
  press('계속하기');
  assertEqual(clocks(), 1, '재개');
});

test('시계가 멈춘 동안에는 판이 흐려지고, 이어서 두면 다시 보임', () => {
  const veiled = () => el('game-canvas').classList.contains('veiled');
  newGame(1);
  assert(!veiled(), '두는 중');
  for (const [name, show] of [['일시정지', pause], ['설정', () => el('btn-settings').click()], ['도움말', () => key('F1')],
    ['새 게임', () => el('btn-new').click()], ['다시 하기', () => el('btn-restart').click()], ['나가기', () => el('btn-exit').click()]]) {
    show();
    assert(open() && clocks() === 0 && veiled(), `${name}: 창이 뜨면 흐려짐`);
    for (const fn of heard.keydown) fn({ code: 'Escape', key: 'Escape', ctrlKey: false, metaKey: false, altKey: false, target: null, preventDefault: noop });
    assert(!open() && clocks() === 1 && !veiled(), `${name}: 닫으면 보임`);
  }
});

test('다시 하기와 포기의 연출, 결과 창에서는 판이 보임', () => {
  const veiled = () => el('game-canvas').classList.contains('veiled');
  newGame(1); restart();
  assert(!veiled(), '다시 하기의 연출');
  advance(5000);
  assert(!veiled() && clocks() === 1, '다시 시작한 판');
  giveUp();
  assert(!veiled(), '포기의 연출');
  advance(5000);
  assert(open() && !veiled(), '결과 창');
  press('새 게임');
  assert(!veiled(), '다음 판');
});

test('나가기는 "종료"라고 묻는다: "닫기"는 창만 닫는 말로 읽힐 수 있다', () => {
  newGame(1);
  el('btn-exit').click();
  assert(panel.textContent.includes('게임을 종료할까요?') && !panel.textContent.includes('닫'), panel.textContent);
  assert(panel.querySelectorAll('button').some(b => b.textContent === '종료'), '종료 단추');
  press('계속하기');
  assertEqual(clocks(), 1, '이어서 둔다');
});

test('앱 안에서 "종료"를 누르면 앱에 닫아 달라고 한 번 알린다', () => {
  const sent = [];
  window.FreecellApp = { postMessage: m => sent.push(m) };
  try {
    newGame(1);
    el('btn-exit').click();
    assertEqual(sent.length, 0, '묻는 동안에는 알리지 않는다');
    press('종료');
    advance(1000);
    assertEqual(sent.join(), 'exit', '앱에 간 말');
  } finally { delete window.FreecellApp; }
});

test('앱의 뒤로 가기: 열린 창부터 닫고, 없으면 묻고, 묻는 중에 한 번 더 누르면 종료', () => {
  const sent = [], back = () => assertEqual(window.freecellBack(), 'done', '게임이 처리했다');
  window.FreecellApp = { postMessage: m => sent.push(m) };
  try {
    newGame(1);
    el('btn-settings').click();
    back();
    assert(!open() && clocks() === 1, '설정만 닫는다');
    back();
    assert(panel.textContent.includes('게임을 종료할까요?') && clocks() === 0, '묻는다');
    press('계속하기');
    assert(!open() && clocks() === 1 && !sent.length, '이어서 둔다');
    back(); back();
    assertEqual(sent.join(), 'exit', '두 번째 누름에 앱을 닫는다');
    press('계속하기');
  } finally { delete window.FreecellApp; }
});

suite('게임 번호 칸');

test('범위 밖·풀 수 없는 번호는 알리고 창에 머문다. Enter 로도 시작한다', () => {
  for (const [text, want] of [['0', /1부터 32000/], ['32001', /1부터 32000/], ['12a', /1부터 32000/], ['11982', /풀 수 없는/]]) {
    newGame(text);
    const error = panel.querySelector('.error');
    assert(open() && !error.hidden && want.test(error.textContent), `${text}: ${error.textContent}`);
    press('계속하기');
  }
  el('btn-new').click();
  const input = panel.querySelector('.number input');
  input.value = ' 777 ';
  input.fire('keydown', { key: 'Enter' });
  assert(!open());
  assertEqual(el('game-info').textContent.split(' ')[0], '#777');
});

test('비워 두면 고른 난이도의 판이 나온다', () => {
  for (const name of ['하', '중', '상']) {
    el('btn-new').click(); press(name); press('새 게임');
    assert(el('game-info').textContent.endsWith(` ${name}`), el('game-info').textContent);
  }
});

suite('경과 시간');

test('일시정지할 때 1초 미만의 경과 시간이 버려지지 않음', () => {
  newGame(1);
  for (let i = 0; i < 2; i++) {
    advance(1900);
    pause();
    advance(5000);           // 멈춘 동안은 흐르지 않음
    press('계속하기');
  }
  advance(1000);
  // 1.9초 + 1.9초 + 1.0초 = 4.8초
  assertEqual(el('timer-value').textContent, '0:04');
});

suite('드래그 중 되돌리기');

test('되돌리기를 하면 진행 중인 드래그가 취소됨 (보이던 카드와 다른 카드가 옮겨지는 것 방지)', () => {
  newGame(1); frames(80);     // 나눠 주는 카드가 모두 놓일 때까지
  key('Digit1'); key('KeyU'); // Tableau1 맨 위 카드 → FreeCell1
  assertEqual(el('moves-value').textContent, '1', '이동 1회');

  // Tableau2 맨 위 카드(7번째)를 마우스로 집는다
  const L = calcLayout(800, 600);
  const canvas = el('game-canvas');
  canvas.fire('mousedown', { button: 0, clientX: L.tabX[1] + 5, clientY: L.tableauY + 6 * L.stackGap + 5 });
  assert(canvas.classList.contains('dragging'), '드래그 시작');

  el('btn-undo').click();
  assert(!canvas.classList.contains('dragging'), '드래그 취소');
});

suite('자동저장에 기록되는 경과 시간');

const near = (a, b) => Math.abs(a - b) < 1e-6;

test('이동 후 자동저장은 저장 시점까지 흐른 시간을 기록 (1초 단위로 잘리지 않음)', async () => {
  newGame(1);
  advance(1900);
  key('Digit1'); key('KeyU'); // 이동 → 0.8초 뒤 자동저장
  advance(800);
  await tick();
  const snap = saved.get('autosave');
  assert(snap, '저장됨');
  assert(near(snap.elapsed, 2.7), `기대 2.7초, 실제 ${snap.elapsed}`);
});

test('페이지를 닫을 때의 저장도 그 시점까지 흐른 시간을 기록', async () => {
  newGame(1);
  advance(1900);
  for (const fn of heard.pagehide ?? []) fn({});
  await tick();
  const snap = saved.get('autosave');
  assert(snap, '저장됨');
  assert(near(snap.elapsed, 1.9), `기대 1.9초, 실제 ${snap.elapsed}`);
});

test('일시정지 중 페이지를 닫아도 멈춘 동안의 시간은 더해지지 않음', async () => {
  newGame(1);
  advance(1500);
  pause();
  advance(60000);
  for (const fn of heard.pagehide ?? []) fn({});
  await tick();
  assert(near(saved.get('autosave').elapsed, 1.5), `실제 ${saved.get('autosave').elapsed}`);
  press('계속하기');
});

suite('화면이 가려질 때 (다른 앱이나 탭으로 가기, 화면 끄기)');

const show = (visible) => {
  document.visibilityState = visible ? 'visible' : 'hidden';
  document.hidden = !visible;
  for (const fn of heard.visibilitychange) fn({});
};

test('두던 판은 일시정지하고, 가려진 동안의 시간은 더하지 않는다', async () => {
  newGame(1);
  advance(1900);
  show(false);
  assert(open() && clocks() === 0, '일시정지 창이 뜨고 시계가 멈춤');
  await tick();
  assert(near(saved.get('autosave').elapsed, 1.9), `실제 ${saved.get('autosave').elapsed}`);
  advance(600000);
  show(true);
  assert(open() && clocks() === 0, '돌아와도 누를 때까지 멈춰 있음');
  press('계속하기');
  advance(2000);           // 1.9초 + 2초 = 3.9초
  assertEqual(el('timer-value').textContent, '0:03');
  assertEqual(clocks(), 1, '다시 간다');
});

test('이미 떠 있는 창은 바꾸지 않는다', () => {
  newGame(1);
  el('btn-settings').click();
  const text = panel.textContent;
  show(false); show(true);
  assertEqual(panel.textContent, text, '설정 창 그대로');
  key('Escape');
  assert(!open() && clocks() === 1, '닫으면 이어진다');
});

test('끌던 카드는 놓고, 연출 중에는 창을 띄우지 않는다', () => {
  newGame(1); frames(80);
  const L = calcLayout(800, 600), canvas = el('game-canvas');
  canvas.fire('mousedown', { button: 0, clientX: L.tabX[1] + 5, clientY: L.tableauY + 6 * L.stackGap + 5 });
  assert(canvas.classList.contains('dragging'), '드래그 시작');
  show(false); show(true);
  assert(!canvas.classList.contains('dragging'), '드래그 취소');
  press('계속하기');
  restart();
  show(false); show(true);
  assert(!open(), '다시 하기의 연출');
  advance(5000);
  assertEqual(clocks(), 1, '연출이 끝나면 새 판의 시계가 돈다');
});

suite('되돌리기 버튼 활성 상태');

test('일시정지 중에는 되돌리기가 되지 않고, 재개하면 다시 됨', () => {
  newGame(1);
  key('Digit1'); key('KeyU');
  assert(!el('btn-undo').disabled, '이동 후 켜짐');
  pause();
  assert(open(), '일시정지 창이 판을 덮음');
  key('KeyZ');
  assertEqual(el('moves-value').textContent, '1', '글쇠로도 되돌려지지 않음');
  press('계속하기');
  assert(!el('btn-undo').disabled, '재개 후 켜짐');
});

suite('자동 올리기');

test('도는 동안에는 카드를 잡거나 되돌릴 수 없고, 끝나면 다시 됨', () => {
  // A 가 바로 올라가는 판을 찾는다
  let n = 1;
  for (; n < 200; n++) { newGame(n); if (!el('btn-auto-complete').disabled) break; }
  frames(80);
  el('btn-auto-complete').click();
  const after = Number(el('moves-value').textContent);
  assert(after >= 1, '첫 장은 바로 올라감');
  advance(5000); frames(40);
  assert(el('btn-auto-complete').disabled, '더 올릴 것이 없으면 꺼짐');
  assert(!el('btn-undo').disabled, '되돌리기 켜짐');
});

suite('통계');

/** 통계가 저장되는 곳을 진짜처럼 두고 run 을 한다. 난이도마다 "판/승" 을 돌려준다. */
async function counting(run) {
  const real = globalThis.localStorage, kept = new Map();
  globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  try { await run(); } finally { globalThis.localStorage = real; }
  const s = JSON.parse(kept.get('freecell.stats') ?? 'null');
  return s && Object.values(s.levels).reduce((a, l) => [a[0] + l.played, a[1] + l.won], [0, 0]).join('/');
}
/** 첫 줄의 끝 카드를 첫 프리셀로 */
const oneMove = () => { key('Digit1'); key('KeyU'); };

test('두던 판을 버리거나 포기하면 진 판으로 한 번만 세고, 두지 않은 판은 세지 않음', async () => {
  newGame(1); advance(2000);
  assertEqual(await counting(() => newGame(2)), null, '한 수도 두지 않음');
  oneMove();
  assertEqual(el('moves-value').textContent, '1', '한 수를 둠');
  assertEqual(await counting(() => newGame(3)), '1/0', '버림');
  oneMove();
  assertEqual(await counting(() => { giveUp(); advance(5000); press('새 게임'); }), '1/0', '포기한 다음 새 게임');
});
