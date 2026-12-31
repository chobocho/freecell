// 렌더러 이펙트 (패배 이펙트에 포함되는 카드)
import { Figure, CardNumber } from '../dist/card.js';
import { DeckIndex } from '../dist/deck.js';
import { Fountain, Sweep, jetPose } from '../dist/endings.js';
import { suite, test, assert, assertEqual, makeOpen, makeInputEnv } from './helpers.mjs';

suite('Renderer - 패배 이펙트 대상 카드');

/** 이펙트로 타는 카드 목록 (렌더러 내부 상태를 직접 확인) */
const flying = (renderer) => renderer.ending?.cards ?? [];

/** 게임 #1 에서 FreeCell 1 에 카드 한 장, Foundation 1 에 카드 두 장이 놓인 판 */
function boardWithFreeAndFoundation() {
  const env = makeInputEnv(1);
  assert(env.game.moveCard(DeckIndex.Tableau1, DeckIndex.Free1, 1), '준비: FreeCell 로 이동');
  const found = env.game.getDeck(DeckIndex.Found1);
  found.push(makeOpen(Figure.Club, CardNumber.Ace));
  found.push(makeOpen(Figure.Club, CardNumber.Two));
  return env;
}

function totalCards(game) {
  let n = 0;
  for (let i = DeckIndex.Found1; i <= DeckIndex.Tableau8; i++) n += game.getDeck(i).size();
  return n;
}

test('테이블 위의 모든 카드가 탄다 (Tableau 뿐 아니라 FreeCell·Foundation 포함)', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.startFailEffect(game);
  assertEqual(flying(renderer).length, totalCards(game));
});

test('FreeCell 의 카드는 FreeCell 자리에서 탄한다', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  const card = game.getDeck(DeckIndex.Free1).top();
  const rect = renderer.getCardRect(DeckIndex.Free1, 0, game);
  renderer.startFailEffect(game);
  const anim = flying(renderer).find(c => c.card === card);
  assert(anim, 'FreeCell 카드가 이펙트에 포함');
  assertEqual(anim.x, rect.x);
  assertEqual(anim.y, rect.y);
});

test('Foundation 에 쌓인 카드는 전부 Foundation 자리에서 탄한다', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  const deck = game.getDeck(DeckIndex.Found1);
  const rect = renderer.getCardRect(DeckIndex.Found1, deck.size() - 1, game);
  renderer.startFailEffect(game);
  const anims = flying(renderer).filter(c => c.card === deck.get(0) || c.card === deck.get(1));
  assertEqual(anims.length, 2);
  assert(anims.every(c => c.x === rect.x && c.y === rect.y), '같은 자리에서 탄');
});

test('같은 카드가 두 번 들어가지 않는다 (이중 표시 없음)', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.startFailEffect(game);
  const cards = flying(renderer).map(c => c.card);
  assertEqual(new Set(cards).size, cards.length);
});

test('이펙트를 다시 시작하면 이전 카드 목록을 버리고 새로 만든다', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.startFailEffect(game);
  renderer.startFailEffect(game);
  assertEqual(flying(renderer).length, totalCards(game));
  assert(renderer.ending);
});

test('stopEffects: 이펙트를 즉시 끝내고 카드 목록을 비운다', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.startFailEffect(game);
  renderer.stopEffects();
  assertEqual(flying(renderer).length, 0);
  assert(!renderer.ending);
});

suite('Renderer - 패배 이펙트 그리기');

/** 어떤 메서드 호출·속성 대입도 받아 주는 가짜 2D 컨텍스트 */
function fakeCtx() {
  return new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : /Gradient$/.test(k) ? () => ({ addColorStop() {} }) : () => {}),
    set: (t, k, v) => { t[k] = v; return true; },
  });
}

test('불이 닿기 전에는 모든 카드가 제자리에, 쌓인 순서(아래 → 위)대로 있다', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.ctx = fakeCtx();
  const drawn = [];
  renderer.art.draw = (_ctx, name, x, y) => drawn.push({ name, x, y });
  renderer.startFailEffect(game);
  renderer._stepEnding(0.001);
  assertEqual(drawn.length, totalCards(game), '모든 카드가 한 번씩');
  const deck = game.getDeck(DeckIndex.Tableau2), idx = [];
  for (let ci = 0; ci < deck.size(); ci++) {
    const rect = renderer.getCardRect(DeckIndex.Tableau2, ci, game), i = drawn.findIndex(d => d.name === deck.get(ci).imageName);
    assertEqual(drawn[i].x, rect.x); assertEqual(drawn[i].y, rect.y);
    idx.push(i);
  }
  assert(idx.every((v, k) => k === 0 || v > idx[k - 1]), '아래 카드부터 그림');
});

test('불은 아래에서 위로 번지고, 끝나기 전에 모든 카드에 닿는다', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.startFailEffect(game);
  const e = renderer.ending, L = renderer.getLayout(), at = (x, y) => e.when[e.index(x, y)];
  for (const c of e.cards) for (const [u, v] of [[0.1, 0.1], [0.9, 0.1], [0.5, 0.5], [0.1, 0.9], [0.9, 0.9]]) {
    const w = at(c.x + L.cardW * u, c.y + L.cardH * v);
    assert(w >= 0 && w <= 1.03, `닿는 때 ${w}`);
  }
  for (let d = DeckIndex.Tableau1; d <= DeckIndex.Tableau8; d++) {
    const x = L.tabX[d - DeckIndex.Tableau1] + L.cardW / 2;
    assert(at(x, renderer.getDeckBottomY(d, game) - 4) < at(x, L.tableauY + 4), `줄 ${d}: 아래가 먼저`);
  }
});

suite('Renderer - 승리와 다시 하기 연출');

/** 네 무늬를 다 올린 판 */
function won(W = 800, H = 600) {
  const env = makeInputEnv(1), L = { ...env.renderer.getLayout(), W, H };
  const cards = [];
  for (let f = 0; f < 4; f++) for (let n = 1; n <= 13; n++) cards.push({ card: makeOpen(f + 1, n), x: L.foundX[f], y: L.foundY[f] });
  return { cards, stage: { W, H, cardW: L.cardW, cardH: L.cardH, dpr: 1 } };
}

test('분수: 어느 화면에서도 카드가 옆이나 바닥으로 새지 않고, 바닥의 좌우를 고루 쓴다', () => {
  for (const [W, H] of [[1280, 740], [800, 600], [374, 660], [844, 350]]) {
    const { cards, stage } = won(W, H), e = new Fountain(cards, stage), hits = [0, 0, 0, 0];
    for (const j of e.jets) {
      for (let t = j.t0; t < 2.4; t += 0.02) {
        const p = jetPose(j, stage, e.g, t);
        // 처음 놓인 자리에서 곧게 떨어지므로 위로도 벗어나지 않는다
        assert(p.x >= stage.cardW / 2 - 1e-6 && p.x <= W - stage.cardW / 2 + 1e-6 && p.y <= H - stage.cardH / 2 + 1e-6 && p.y >= 0, `${W}x${H} ${p.x},${p.y}`);
      }
      hits[Math.min(3, Math.floor(jetPose(j, stage, e.g, j.t0 + j.fall).x / W * 4))]++;
    }
    assert(hits.every(n => n >= 4), `${W}x${H} ${hits}`);
  }
});

test('분수: 소리의 순간은 이른 것부터이고, 결과보다 먼저 터진다', () => {
  const { cards, stage } = won(), e = new Fountain(cards, stage);
  assert(e.beats.every((b, i) => i === 0 || b.at >= e.beats[i - 1].at));
  assertEqual(e.beats.at(-1).beat, 'burst');
  assert(e.beats.at(-1).at < e.ready && e.ready <= 4.6 && e.end > e.ready);
  assertEqual(new Set(e.jets.map(j => j.ring)).size, 52, '고리의 자리가 겹치지 않음');
});

test('다시 하기: 1초 안에 끝나고, 모든 카드를 걷는다', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.startSweepEffect(game);
  assert(renderer.ending instanceof Sweep && renderer.ending.ready < 0.8);
  assertEqual(renderer.ending.cards.length, totalCards(game));
});

test('이펙트를 끄면 바로 다음으로 넘어간다', () => {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.fx = false;
  let n = 0;
  renderer.startFailEffect(game, () => n++); renderer.startWinEffect(game, () => n++); renderer.startSweepEffect(game, () => n++);
  assertEqual(n, 3); assertEqual(renderer.ending, null);
});

suite('Renderer - 화면 갱신이 느릴 때의 이펙트 속도');

/** 프레임 간격(ms)을 정해 render() 를 반복 호출하고, 이펙트가 끝날 때까지 걸린 프레임 수를 돌려준다 */
function framesUntilFailDone(frameMs, maxFrames) {
  const { game, renderer } = boardWithFreeAndFoundation();
  renderer.ctx = fakeCtx();
  renderer.art.draw = () => {};
  game.giveUp();
  const realNow = performance.now;
  let t = 1000;
  performance.now = () => t;
  try {
    renderer.startFailEffect(game);
    for (let n = 1; n <= maxFrames; n++) {
      t += frameMs;
      renderer.render(game, { isDragging: false, cards: [] }, { selectedDeck: null, ctrlHeld: false });
      if (!renderer.ending) return n;
    }
    return Infinity;
  } finally {
    performance.now = realNow;
  }
}

test('초당 2프레임이어도 패배 이펙트는 실제 시간으로 몇 초 안에 끝난다 (슬로모션 아님)', () => {
  // 이펙트 길이는 약 2.3초(재가 사라질 때까지) → 0.5초 간격이면 5~6프레임
  const n = framesUntilFailDone(500, 200);
  assert(n <= 6, `6프레임(3초) 안에 끝나야 함, 실제 ${n}프레임`);
});

test('초당 60프레임일 때의 길이는 2~2.5초', () => {
  const n = framesUntilFailDone(1000 / 60, 600);
  assert(n >= 120 && n <= 150, `실제 ${n}프레임`);
});

test('한 프레임에 아주 긴 시간이 지나도(탭 복귀 등) 한 번에 최대 1초만 진행', () => {
  const n = framesUntilFailDone(60000, 200);
  assert(n >= 3 && n <= 6, `실제 ${n}프레임`);
});
