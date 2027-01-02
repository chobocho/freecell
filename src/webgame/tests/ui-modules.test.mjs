// 화면을 모르는 모듈: 배치, 손맛, 비행, 설정, 꾸미기, 도움말. 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { calcLayout, columnYs, CARD_RATIO, READABLE } from '../dist/layout.js';
import { FxClock, squash, freezeMs, SLAM_MS } from '../dist/feel.js';
import { Flights, cardKey, poseOf } from '../dist/flights.js';
import { defaultSettings, parseSettings } from '../dist/settings.js';
import { BACKGROUNDS, FRONTS, bgImage, frontCell } from '../dist/theme.js';
import { HELP, PRIVACY_TITLE, PRIVACY_URL, isJihee } from '../dist/help.js';
import { Card, Figure } from '../dist/card.js';
import { FoundationDeck, FreeCellDeck, TableauDeck } from '../dist/deck.js';
import { FreecellGame } from '../dist/freecell.js';
import { UNSOLVABLE_GAMES, parseGameNumber } from '../dist/gamenumber.js';
import { makeInputEnv, touchOnTop } from './helpers.mjs';

const root = new URL('../', import.meta.url);
/** 판이 놓이는 칸의 크기(창에서 위아래 띠를 뺀 것) */
const BOARDS = [[344, 760], [882, 300], [832, 690], [750, 710], [1920, 1015], [1080, 1790], [360, 520], [374, 680], [844, 340], [374, 300], [667, 280]];

test('배치: 어느 크기에서도 카드가 화면 안에 있고 겹치지 않는다', () => {
  for (const [W, H] of BOARDS) {
    const L = calcLayout(W, H), at = `${W}x${H}`;
    // 열여섯 자리의 네모: 화면 안에 있고 서로 닿지 않는다
    const cells = [...L.foundX.map((x, i) => [x, L.foundY[i]]), ...L.freeX.map((x, i) => [x, L.freeY[i]]), ...L.tabX.map(x => [x, L.tableauY])];
    assert.equal(cells.length, 16);
    for (const [x, y] of cells) assert.ok(x >= 0 && y >= 0 && x + L.cardW <= W && y + L.cardH <= H, `${at} 화면 밖 ${x},${y}`);
    cells.forEach(([x, y], i) => cells.slice(i + 1).forEach(([u, v]) =>
      assert.ok(Math.abs(x - u) >= L.cardW + 2 || Math.abs(y - v) >= L.cardH + 2, `${at} 겹침 ${x},${y} ${u},${v}`)));
    assert.ok(Math.max(...L.foundX) < Math.min(...L.freeX), '올리는 칸은 왼쪽, 프리셀은 오른쪽');
    assert.ok(Math.abs(L.cardH / L.cardW - CARD_RATIO) < 0.05);
    // 처음의 일곱 장은, 정사각형에 가까운 아주 낮은 창이 아니면 열 장까지, 덮인 카드의 숫자와 무늬가 다 보인다
    for (const n of H < 480 ? [7] : [7, 10]) {
      const y = columnYs(n, L);
      assert.ok(y[1] - y[0] >= Math.floor(L.cardH * READABLE) - 1, `${at} ${n}장의 간격 ${y[1] - y[0]} / ${L.cardH}`);
    }
    // 가장 긴 줄: 처음의 일곱 장 위에 Q 부터 2 까지 이어진 열여덟 장
    const ys = columnYs(18, L);
    assert.ok(ys.at(-1) + L.cardH <= H, `${at} 긴 줄이 넘침: ${ys.at(-1) + L.cardH}`);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] > ys[i - 1], `${at} 카드가 포개짐`);
  }
});

test('시계: 멈춘 동안 시각이 그대로이고, 풀리면 건너뛰지 않고 이어진다', () => {
  const c = new FxClock();
  assert.equal(c.now(1000), 1000);
  c.hitStop(50, 1000);
  assert.equal(c.now(1000), 1000);
  assert.equal(c.now(1049), 1000);
  assert.equal(c.now(1050), 1000);
  assert.equal(c.now(1060), 1010);
  c.hitStop(50, 1100); c.hitStop(50, 1120);            // 겹치면 늦게 끝나는 쪽까지만
  assert.equal(c.now(1169), 1050);
  assert.equal(c.now(1180), 1060);
  // 어떤 순서로 불러도 뒤로 가지 않는다
  let prev = 0;
  for (let t = 1180; t < 1400; t += 7) { if (t % 3 === 0) c.hitStop(20, t); const n = c.now(t); assert.ok(n >= prev); prev = n; }
});

test('손맛: 눌림은 끝에서 0 이고, 세기가 클수록 오래 멈춘다', () => {
  assert.ok(Math.abs(squash(1, 0.2)) < 1e-9);
  assert.ok(freezeMs(0) === 0 && freezeMs(1) < freezeMs(2));
});

const spot = (card, x, y, deck, open = card.isOpen) => [cardKey(card), { card, x, y, deck, open }];
const openCard = (f, n) => { const c = new Card(f, n); c.open(); return c; };

test('비행: 자리가 바뀐 카드만 날고, 끝나면 한 번만 닿는다', () => {
  const a = openCard(Figure.Heart, 5), b = openCard(Figure.Spade, 6), still = openCard(Figure.Club, 1);
  const before = new Map([spot(a, 0, 0, 5), spot(b, 0, 20, 5), spot(still, 300, 0, 7)]);
  const after  = new Map([spot(a, 100, 0, 6), spot(b, 100, 20, 6), spot(still, 300, 0, 7)]);
  const f = new Flights();
  assert.equal(f.launch(before, after, 1000, { style: 'slam', strength: 1, gap: 30 }), 2);
  assert.ok(f.has(a) && f.has(b) && !f.has(still));
  assert.deepEqual([poseOf(f.all()[0], 1000).x, poseOf(f.all()[0], 1000 + SLAM_MS).x], [0, 100]);
  assert.equal(f.landed(1000 + SLAM_MS - 1).length, 0);
  const first = f.landed(1000 + SLAM_MS);
  assert.deepEqual(first.map(x => [x.card, x.last]), [[a, false]]);
  assert.deepEqual(f.landed(1000 + SLAM_MS + 30).map(x => [x.card, x.last]), [[b, true]]);
  assert.equal(f.size, 0);
});

test('비행: 도중에 다시 옮기면 날던 자리에서 이어지고, 같은 자리로 가던 것은 그대로다', () => {
  const a = openCard(Figure.Heart, 5), f = new Flights();
  f.launch(new Map([spot(a, 0, 0, 5)]), new Map([spot(a, 100, 0, 6)]), 0, { style: 'slam', strength: 2 });
  const same = f.all()[0], now = new Map([spot(a, 100, 0, 6)]);
  f.current(now, 150);
  const x = now.get(cardKey(a)).x;
  assert.ok(x > 0 && x < 100);
  f.launch(now, new Map([spot(a, 100, 0, 6)]), 150, { style: 'glide' });
  assert.equal(f.all()[0], same);                        // 세기와 남은 시간을 지킨다
  f.launch(now, new Map([spot(a, 0, 0, 5)]), 150, { style: 'glide' });
  assert.equal(f.size, 1);
  assert.equal(f.all()[0].x0, x);
});

test('설정: 모르는 값과 깨진 글자는 그 항목만 기본값', () => {
  const base = defaultSettings();
  assert.deepEqual(base, { bg: 'felt', front: 'big', sfx: true, music: false, vibrate: true, fx: true, logo: true });
  assert.equal(defaultSettings(true).fx, false);
  assert.equal(parseSettings('{"logo":false}', base).logo, false);
  assert.equal(parseSettings('{"fx":true}', base).logo, true);           // 로고가 없던 때의 저장
  assert.deepEqual(parseSettings('{깨짐', base), base);
  assert.deepEqual(parseSettings(null, base), base);
  assert.deepEqual(parseSettings('{"bg":"blue","front":"없음","sfx":"네","music":true}', base), { ...base, bg: 'blue', music: true });
  assert.equal(parseSettings('{"bg":"walnut"}', base).bg, 'felt');   // 목록에 없는 배경
});

test('꾸미기: 고를 수 있는 것마다 그림 파일이 있고, 52장의 칸이 겹치지 않는다', () => {
  assert.deepEqual(readdirSync(new URL('asset/img/', root)).filter(f => f.startsWith('bg_')).sort(),
    BACKGROUNDS.map(b => `bg_${b.id}.webp`).sort());   // 쓰지 않는 배경이 배포본에 섞이지 않는다
  for (const b of BACKGROUNDS) assert.ok(existsSync(new URL(bgImage(b.id), root)), b.id);
  for (const x of FRONTS) assert.ok(existsSync(new URL(x.sheet, root)), x.sheet);
  for (const f of FRONTS) {
    const seen = new Set();
    for (const s of 'shdc') for (const n of ['a', 2, 3, 4, 5, 6, 7, 8, 9, 10, 'j', 'q', 'k']) {
      const c = frontCell(f, `${s}${n}`);
      assert.ok(c.col >= 0 && c.col < c.cols && c.row >= 0 && c.row < c.rows);
      seen.add(`${c.col},${c.row}`);
    }
    assert.equal(seen.size, 52, f.id);
  }
});

test('도움말: 지희가 묻고 보희가 답하며, 말의 길이를 지킨다', () => {
  for (const p of HELP) {
    const says = p.blocks.filter(b => b.kind === 'say');
    assert.ok(isJihee(says[0].face), p.title);
    assert.ok(says.some(s => !isJihee(s.face)), p.title);
    assert.ok(says.length <= 5, p.title);
    for (const s of says) {
      assert.ok(existsSync(new URL(`asset/img/talk_${s.face}.webp`, root)), s.face);
      const lines = s.text.split(/(?<=[.?!])\s+/);
      assert.ok(lines.length <= 4, s.text);
      for (const l of lines) assert.ok(l.length <= 44, `${l.length}자: ${l}`);
    }
  }
});

test('도움말: ○/✕ 예시와 옮길 수 있는 장수가 진짜 규칙과 같고, 적힌 수가 실제와 같다', () => {
  const FIG = { s: Figure.Spade, h: Figure.Heart, d: Figure.Diamond, c: Figure.Club };
  const card = name => openCard(FIG[name[0]], { a: 1, j: 11, q: 12, k: 13 }[name.slice(1)] ?? Number(name.slice(1)));
  let n = 0;
  for (const p of HELP) for (const b of p.blocks) if (b.kind === 'examples') for (const e of b.items) {
    const deck = e.place === 'tableau' ? new TableauDeck() : e.place === 'freecell' ? new FreeCellDeck() : new FoundationDeck(FIG[(e.on ?? e.put)[0]]);
    if (e.on) deck.push(card(e.on));
    assert.equal(deck.canAccept(card(e.put)), e.ok, `${p.title}: ${e.on} ← ${e.put}`);
    n++;
  }
  assert.equal(n, 10);
  // 여러 장 옮기기: 빈 자리를 그 수만큼 남긴 판을 차려 놓고 정말 옮겨 본다. 빈 줄이 아닌 9 위로 옮긴다.
  const runs = HELP.flatMap(p => p.blocks).filter(b => b.kind === 'runs').flatMap(b => b.items);
  assert.equal(runs.length, 3);
  for (const r of runs) {
    const g = new FreecellGame();
    g.deal(1);
    for (let d = 0; d < 16; d++) g.getDeck(d).removeTopRaw(g.getDeck(d).size());
    const from = 8, to = 9;
    for (const c of r.cards) g.getDeck(from).push(card(c));
    g.getDeck(to).push(card('h9'));
    for (let i = r.cells; i < 4; i++) g.getDeck(4 + i).push(card(['sk', 'hk', 'dk', 'ck'][i]));
    for (let i = r.cols; i < 6; i++) g.getDeck(10 + i).push(card(['sq', 'hq', 'dq', 'cq', 'sj', 'hj'][i]));
    assert.deepEqual([g.emptyFreeCellCount(), g.emptyTableauCount()], [r.cells, r.cols]);
    assert.equal(g.moveCard(from, to, r.cards.length), r.ok, r.why);
  }
  const all = JSON.stringify(HELP);
  assert.ok(all.includes(`배경 ${BACKGROUNDS.length}가지, 카드 모양 ${FRONTS.length}가지`));
  for (const n of UNSOLVABLE_GAMES) assert.ok(all.includes(`${n}번`));
  assert.ok(all.includes('AI로 만들었습니다') && all.includes('SIL Open Font License'));
});

test('도움말: 개인정보처리방침이 있고, 게임과 앱이 하는 일과 맞다', () => {
  const page = HELP.at(-1);
  assert.equal(page.title, PRIVACY_TITLE);
  const text = JSON.stringify(page);
  for (const w of ['시행일', '수집하지 않습니다', '이 기기에만', '백업', '진동', '삭제', PRIVACY_URL]) assert.ok(text.includes(w), w);
  // "밖으로 보내지 않는다"고 적었다: 통신하는 코드가 생기면 방침부터 고쳐야 한다(assets.ts 의 fetch 는 묶기 전에 제 파일을 읽는 것이다).
  for (const f of readdirSync(new URL('src/', root)).filter(n => n.endsWith('.ts'))) {
    const code = readFileSync(new URL(`src/${f}`, root), 'utf8');
    assert.ok(!/XMLHttpRequest|WebSocket|sendBeacon|EventSource|RTCPeerConnection/.test(code), f);
    assert.ok(f === 'assets.ts' || !/\bfetch\(/.test(code), f);
  }
  // "진동만 쓴다"고 적었다: 앱의 권한이 늘면 방침부터 고쳐야 한다.
  const manifest = readFileSync(new URL('../cardgame/app/src/main/AndroidManifest.xml', root), 'utf8');
  assert.deepEqual([...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map(m => m[1]), ['android.permission.VIBRATE']);
});

test('게임 번호 칸: 비면 난이도에서, 숫자면 그 번호, 아니면 알림', () => {
  assert.deepEqual(parseGameNumber('  '), { kind: 'blank' });
  assert.deepEqual(parseGameNumber(' 00042 '), { kind: 'number', value: 42 });
  assert.deepEqual(parseGameNumber('32000'), { kind: 'number', value: 32000 });
  for (const s of ['0', '32001', '-1', '1.5', '1e3', '가', '0x10']) assert.match(parseGameNumber(s).message, /1부터 32000/, s);
  assert.match(parseGameNumber('11982').message, /풀 수 없는/);
});

test('끌기: 손가락이 빗나가도 카드가 겹친 자리에 놓이고, 규칙에 맞지 않는 곳은 고르지 않는다', () => {
  const env = makeInputEnv(1), { game, renderer } = env, L = renderer.getLayout();
  const t = touchOnTop(env, 8, 1);
  t.clientX -= L.cardW / 2 - 4;
  env.touch('touchstart', [t]);
  // 카드의 왼쪽 끝을 잡고 둘째 프리셀 위로: 손가락은 칸 사이의 틈에, 카드는 거의 그 칸 위에 있다
  env.touch('touchmove', [{ ...t, clientX: L.freeX[1] - 1, clientY: L.freeY[1] + L.cardH / 2 }]);
  assert.equal(env.input.getDragState().target, 5);
  // 받을 수 없는 줄 위에서는 빛나지 않고, 놓으면 돌아간다
  const bad = [9, 10, 11, 12, 13, 14, 15].find(d => !game.canMove(8, d, 1)), r = renderer.getCardRect(bad, game.getDeck(bad).size() - 1, game);
  const drop = { ...t, clientX: r.x + r.w / 2, clientY: r.y + r.h * 0.9 };
  env.touch('touchmove', [drop]);
  assert.equal(env.input.getDragState().target, null);
  env.touch('touchend', [drop]);
  assert.deepEqual(env.calls, [`back:${bad}`]);
  assert.equal(env.input.getDragState().isDragging, false);
});

test('끌기: 이어지지 않은 뭉치와 자동 올리기 중에는 잡히지 않는다', () => {
  const env = makeInputEnv(1), r = env.renderer.getCardRect(8, 0, env.game);
  assert.ok(env.game.getDeck(8).sequenceLength() < env.game.getDeck(8).size());
  env.mouse('mousedown', r.x + 5, r.y + 3);
  assert.deepEqual([env.calls, env.input.getDragState().isDragging], [['invalid'], false]);
  const busy = makeInputEnv(1, { canGrab: false }), t = busy.renderer.getCardRect(8, busy.game.getDeck(8).size() - 1, busy.game);
  busy.mouse('mousedown', t.x + 5, t.y + 5);
  assert.equal(busy.input.getDragState().isDragging, false);
});

test('글쇠: 창이 떠 있으면 Esc 와 F1 만 받는다', () => {
  const env = makeInputEnv(1, { blocked: true });
  for (const c of ['Digit1', 'KeyU', 'KeyZ', 'KeyN', 'KeyA', 'Space', 'Enter']) env.key(c, '');
  assert.deepEqual(env.calls, []);
  assert.equal(env.input.getKeyboardState().selectedDeck, null);
  env.key('Escape', 'Escape'); env.key('F1', 'F1');
  assert.deepEqual(env.calls, ['escapeModal', 'help']);
});

test('나눠 주기: 52장이 첫 줄부터 한 장씩 돌아가며 뜬다', () => {
  const { game, renderer } = makeInputEnv(7), { before, after } = renderer.dealFrom(game);
  assert.equal(before.size, 52);
  assert.deepEqual([...after.values()].slice(0, 9).map(s => s.deck), [8, 9, 10, 11, 12, 13, 14, 15, 8]);
  assert.ok([...before.values()].every(s => s.y > renderer.getLayout().H));
});

test('버전: 화면에 적힌 것과 package.json 이 같다', () => {
  const v = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;
  assert.ok(readFileSync(new URL('src/ui.ts', root), 'utf8').includes(`VERSION = '${v}'`));
  // 시작 로고 밑의 것은 스크립트보다 먼저 보여야 해서 index.html 에 적혀 있다
  assert.equal(/<div id="splash">.*?버전 ([\d.]+)<\/p><\/div>/.exec(readFileSync(new URL('index.html', root), 'utf8'))?.[1], v);
});
