/**
 * renderer.ts - 판 그리기. 배경은 캔버스 밑의 #bg 가 맡고 여기서는 카드와 연출만 그린다.
 * 가만히 있으면 한 장도 그리지 않는다: render() 가 "더 그릴 것이 있는가"를 돌려주고, 부르는 쪽이 멈춘다.
 */
import { Card } from './card.js';
import { DeckIndex, TOTAL_DECKS } from './deck.js';
import { FreecellGame } from './freecell.js';
import { CardArt } from './cardart.js';
import { Burn, Fountain, Sweep, type Beat, type EndCard, type Ending, type Stage } from './endings.js';
import { drawSuit } from './suits.js';
import { calcLayout, columnYs, type BoardLayout } from './layout.js';
import { Flights, cardKey, poseOf, type Flight, type LaunchOptions, type Spots } from './flights.js';
import {
  BOUNCE_MS, FxClock, freezeMs, markMs, markScale, shakeAmp, shakeMs, sparkCount, squash, squashAmp, type Strength,
} from './feel.js';

export { calcLayout } from './layout.js';
export type { BoardLayout } from './layout.js';

/** 덱 번호 순서대로의 글쇠: 올리는 칸 Q W E R, 프리셀 U I O P, 여덟 줄 1~8 */
export const DECK_KEYS = 'QWERUIOP12345678';

// ─── 타입 정의 ────────────────────────────────────────────────────────────

export interface DragState {
  isDragging: boolean;
  fromDeck:   DeckIndex;
  cards:      Card[];
  x: number; y: number;
  offsetX: number; offsetY: number;
  /** 지금 놓으면 받아 줄 덱 (없으면 null) */
  target: DeckIndex | null;
}

export interface KeyboardSelectState {
  selectedDeck: DeckIndex | null;
  ctrlHeld:     boolean;
}

export interface CardRect { x: number; y: number; w: number; h: number }

interface Bounce { t0: number; amp: number }
interface Mark { x: number; y: number; t0: number; s: Strength }
interface Spark { x: number; y: number; vx: number; vy: number; r: number; t0: number; ms: number; hue: string }

const SPARK_COLORS = ['#ffffff', '#ffe9a8', '#ffd76a'];
const isTableau    = (d: number): boolean => d >= DeckIndex.Tableau1;
const isFoundation = (d: number): boolean => d <= DeckIndex.Found4;

/** 한 프레임에 이펙트를 진행시키는 최대 시간 (초) */
const MAX_FRAME_DT = 1;
// ─── Renderer ─────────────────────────────────────────────────────────────

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  readonly art = new CardArt();
  private layout: BoardLayout;

  /** 끝의 연출(이김, 포기, 다시 하기). 도는 동안 그 카드는 판에 그리지 않는다. */
  private _ending: Ending | null = null;
  /** 연출을 시작한 뒤로 흐른 초와, 다음에 낼 소리의 번호 */
  private _endingTime = 0;
  private _endingBeat = 0;
  /** 이긴 카드가 다 날아갔다: 새 판까지 올리는 칸을 비워 둔다. */
  private _gone = false;
  private _effectDone: (() => void) | null = null;
  /** 끝의 연출이 쓰는 직전 프레임의 시각(ms). 0 이면 다음 프레임에서 기준만 잡는다. */
  private _lastFrameTime = 0;

  private clock   = new FxClock();
  private flights = new Flights();
  private bounces = new Map<number, Bounce>();
  private marks:  Mark[]  = [];
  private sparks: Spark[] = [];
  private glow:   HTMLCanvasElement | null = null;
  private _idleCallbacks: Array<() => void> = [];

  /** 연출을 쓸지. 끄면 카드는 바로 놓이고 소리만 난다. */
  fx = true;
  accent = '#e6c46a';
  /** 카드가 판에 닿은 순간 (소리와 진동은 부르는 쪽이 낸다) */
  onLand: (f: Flight) => void = () => {};
  /** 끝의 연출에서 소리를 낼 순간. n 은 같은 것의 몇 번째인지 */
  onBeat: (beat: Beat, n: number) => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context를 얻을 수 없습니다.');
    this.ctx    = ctx;
    this.layout = calcLayout(canvas.clientWidth, canvas.clientHeight);
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const w   = this.canvas.clientWidth;
    const h   = this.canvas.clientHeight;
    this.canvas.width  = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.layout = calcLayout(w, h);
    this.art.resize(this.layout.cardW, this.layout.cardH, dpr);
    // 날던 카드의 자리는 옛 배치의 것이다: 바로 내려놓는다.
    this._flushFlights();
  }

  getLayout(): BoardLayout { return this.layout; }

  // ─── 자리 ─────────────────────────────────────────────────────────────

  /** 줄의 카드마다 y 좌표 */
  columnYs(deckIdx: DeckIndex, game: FreecellGame): number[] {
    return columnYs(game.getDeck(deckIdx).size(), this.layout);
  }

  /** 덱의 왼쪽 위 귀퉁이. 줄이면 맨 처음 카드의 자리다. */
  private _origin(d: number): { x: number; y: number } {
    const L = this.layout;
    if (isFoundation(d)) return { x: L.foundX[d], y: L.foundY[d] };
    if (isTableau(d)) return { x: L.tabX[d - DeckIndex.Tableau1], y: L.tableauY };
    return { x: L.freeX[d - DeckIndex.Free1], y: L.freeY[d - DeckIndex.Free1] };
  }

  /** 덱의 특정 카드 화면 좌표 */
  getCardRect(deckIdx: DeckIndex, cardIdx: number, game: FreecellGame): CardRect {
    const { cardW: w, cardH: h } = this.layout, o = this._origin(deckIdx);
    return { x: o.x, y: isTableau(deckIdx) ? this.columnYs(deckIdx, game)[cardIdx] ?? o.y : o.y, w, h };
  }

  /** 덱의 맨 아래 y 좌표 (줄이면 맨 위 카드의 아래쪽 끝) */
  getDeckBottomY(deckIdx: DeckIndex, game: FreecellGame): number {
    return this.getCardRect(deckIdx, game.getDeck(deckIdx).size() - 1, game).y + this.layout.cardH;
  }

  /** 지금 모든 카드가 보이는 자리. 끌고 있는 카드는 손가락의 자리, 날고 있는 카드는 나는 자리다. O(52) */
  spots(game: FreecellGame, drag?: DragState): Spots {
    const out: Spots = new Map();
    for (let d = 0; d < TOTAL_DECKS; d++) {
      const cards = game.getDeck(d as DeckIndex).toArray(), o = this._origin(d);
      const ys = isTableau(d) ? columnYs(cards.length, this.layout) : null;
      cards.forEach((card, i) => out.set(cardKey(card), { card, x: o.x, y: ys ? ys[i] : o.y, open: true, deck: d }));
    }
    this.flights.current(out, this.clock.now(performance.now()));
    if (drag?.isDragging) {
      drag.cards.forEach((card, i) => {
        const s = out.get(cardKey(card));
        if (s) { s.x = drag.x - drag.offsetX; s.y = drag.y - drag.offsetY + i * this.layout.stackGap; }
      });
    }
    return out;
  }

  /**
   * 나눠 주기 전: 모두 화면 아래 한가운데에 모여 있다. 나눠 주는 순서(첫 줄부터 한 장씩 돌아가며)로 담으므로,
   * 날아가는 순서도 그대로다: launch 는 뒤의 자리(after)를 차례대로 띄운다.
   */
  dealFrom(game: FreecellGame): { before: Spots; after: Spots } {
    const all = this.spots(game), L = this.layout, before: Spots = new Map(), after: Spots = new Map();
    for (let row = 0; row < 7; row++) for (let d = DeckIndex.Tableau1; d <= DeckIndex.Tableau8; d++) {
      const card = game.getDeck(d).get(row);
      if (!card) continue;
      const key = cardKey(card);
      after.set(key, all.get(key)!);
      before.set(key, { card, x: (L.W - L.cardW) / 2, y: L.H + 8, open: true, deck: -1 });
    }
    return { before, after };
  }

  /** before 에서 지금 판의 자리로 카드를 날린다. */
  fly(before: Spots, game: FreecellGame, opts: LaunchOptions): void {
    // 새 판의 자리를 볼 때는 날고 있던 것의 자리가 아니라 앉을 자리를 본다.
    const t = this.clock.now(performance.now()), keep = this.flights;
    this.flights = new Flights();
    const after = this.spots(game);
    this.flights = keep;
    this.flights.launch(before, after, t, opts);
    if (!this.fx) this._flushFlights();
  }

  /** 끌던 카드를 놓지 못했을 때 제자리로 돌려보낸다. */
  flyHome(drag: DragState, game: FreecellGame): void {
    this.fly(this.spots(game, drag), game, { style: 'glide' });
  }

  /** 새 판을 나눠 준다. */
  deal(game: FreecellGame, opts: LaunchOptions): void {
    const { before, after } = this.dealFrom(game);
    this.flights.launch(before, after, this.clock.now(performance.now()), opts);
    if (!this.fx) this._flushFlights();
  }

  isFlying(card: Card): boolean { return this.flights.has(card); }

  /** 나는 카드가 모두 앉은 뒤에 부른다. 이미 앉아 있으면 바로. */
  whenLanded(cb: () => void): void {
    if (this.flights.size === 0) cb(); else this._idleCallbacks.push(cb);
  }

  private _flushFlights(): void {
    const done = this.flights.landed(Infinity);
    for (const f of done) this.onLand(f);
    this._settled();
  }
  private _settled(): void {
    if (this.flights.size > 0) return;
    for (const cb of this._idleCallbacks.splice(0)) cb();
  }

  /** 새 판을 시작할 때: 남아 있는 연출을 모두 버린다(알림도 부르지 않는다). */
  stopEffects(): void {
    this.flights.clear(); this.bounces.clear(); this.marks = []; this.sparks = [];
    this._idleCallbacks = [];
    this._ending = null; this._gone = false;
    this._effectDone = null;
    this._lastFrameTime = 0;
  }

  /** 닿은 순간의 손맛: 눌림, 자국, 불티, 멈칫, 흔들림. */
  impact(f: Flight, stop = true): void {
    if (!this.fx) return;
    const s = f.strength, L = this.layout, real = performance.now(), t = this.clock.now(real);
    const x = f.x1 + L.cardW / 2, y = f.y1 + L.cardH / 2;
    this.bounces.set(f.key, { t0: t, amp: squashAmp(s) });
    this.marks.push({ x, y, t0: t, s });
    for (let i = sparkCount(s); i > 0; i--) {
      const a = Math.random() * Math.PI * 2, v = 70 + Math.random() * (170 + 60 * s);
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, r: 1.5 + Math.random() * 2.5, t0: t, ms: 460, hue: SPARK_COLORS[i % 3] });
    }
    if (stop) this.clock.hitStop(freezeMs(s), real);
    // 흔들림은 합성기에 맡긴다: 캔버스를 다시 그리지 않는다.
    const a = shakeAmp(s), zoom = s === 2 ? ' scale(1.014)' : '';
    this.canvas.animate(
      [`translate(0,0)${zoom}`, `translate(${a}px,${-a * 0.6}px)${zoom}`, `translate(${-a * 0.7}px,${a * 0.5}px)`, `translate(${a * 0.35}px,${a * 0.2}px)`, 'translate(0,0)']
        .map(transform => ({ transform })),
      { duration: shakeMs(s), easing: 'ease-out' });
  }

  // ─── 메인 렌더 ────────────────────────────────────────────────────────

  /** 한 장을 그린다. 다음 프레임이 더 필요하면 true. */
  render(game: FreecellGame, drag: DragState, kbState: KeyboardSelectState): boolean {
    const { ctx } = this, L = this.layout, real = performance.now();
    let t = this.clock.now(real);
    for (const f of this.flights.landed(t)) this.onLand(f);
    this._settled();
    t = this.clock.now(real);

    // 끝난 눌림은 시간으로 지운다. 그릴 때 지우면 바로 다른 카드에 덮인 것이 남아 화면을 끝없이 다시 그린다.
    for (const [key, b] of this.bounces) if (t - b.t0 >= BOUNCE_MS) this.bounces.delete(key);

    ctx.clearRect(0, 0, L.W, L.H);
    this._drawBoard(game, drag, kbState, t);
    for (const f of this.flights.all()) this._drawFlight(f, t);
    this._drawImpacts(t);
    if (drag.isDragging) this._drawDragCards(drag);
    if (kbState.ctrlHeld) this._drawKeyOverlay(game);

    // 끝의 연출은 실제로 흐른 시간만큼 진행한다: 화면 갱신이 느려도 슬로모션이 되지 않는다.
    // 탭이 가려졌다 돌아온 것처럼 간격이 아주 길면 한 번에 MAX_FRAME_DT 까지만.
    if (this._ending) {
      const dt = this._lastFrameTime > 0 ? Math.min((real - this._lastFrameTime) / 1000, MAX_FRAME_DT) : 1 / 60;
      this._lastFrameTime = real;
      this._stepEnding(dt);
    }
    return this.isAnimating || this.bounces.size > 0 || this.marks.length > 0 || this.sparks.length > 0;
  }

  private _drawBoard(game: FreecellGame, drag: DragState, kbState: KeyboardSelectState, t: number): void {
    const held = new Set(drag.isDragging ? drag.cards : []);
    // 포기한 판은 연출이 끝난 뒤에도 카드가 되살아나 보이지 않게 계속 비워 둔다.
    const winning = this._ending instanceof Fountain || this._gone;
    const gone = (this._ending !== null && !winning) || game.state === 'lost';
    const resting = (c: Card): boolean => !held.has(c) && !this.flights.has(c);

    for (let d = 0; d < TOTAL_DECKS; d++) {
      const o = this._origin(d), cards = game.getDeck(d as DeckIndex).toArray();
      this._drawSlot(o.x, o.y, isFoundation(d) ? 'cdhs'[d] : isTableau(d) ? '' : 'free');
      if (gone || (winning && isFoundation(d))) continue;
      if (isTableau(d)) {
        const ys = columnYs(cards.length, this.layout);
        cards.forEach((card, i) => { if (resting(card)) this._drawCard(card, o.x, ys[i], t); });
      } else {
        // 쌓인 것 가운데 놓여 있는 맨 위 한 장만 그린다.
        for (let k = cards.length - 1; k >= 0; k--) if (resting(cards[k])) { this._drawCard(cards[k], o.x, o.y, t); break; }
      }
    }
    if (gone) return;
    // 고른 덱과, 지금 놓으면 받아 줄 덱
    if (kbState.selectedDeck !== null) this._drawSelectHighlight(this._deckBox(kbState.selectedDeck, game));
    if (drag.isDragging && drag.target !== null) this._drawSelectHighlight(this._deckBox(drag.target, game));
  }

  /** 덱에서 강조할 자리: 줄은 전체, 나머지는 한 칸. */
  private _deckBox(di: DeckIndex, game: FreecellGame): CardRect {
    const o = this._origin(di);
    return { ...o, w: this.layout.cardW, h: this.getDeckBottomY(di, game) - o.y };
  }

  private _drawDragCards(drag: DragState): void {
    const { ctx, layout: L } = this;
    const x = drag.x - drag.offsetX, y = drag.y - drag.offsetY;
    // 들어 올린 느낌: 조금 크게, 밑에 넓은 그림자.
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.roundRect(x + L.cardW * 0.05, y + L.cardH * 0.07, L.cardW, L.cardH + (drag.cards.length - 1) * L.stackGap, L.cardW * 0.08);
    ctx.fill();
    ctx.translate(x + drag.offsetX, y + drag.offsetY);
    ctx.scale(1.04, 1.04);
    ctx.translate(-x - drag.offsetX, -y - drag.offsetY);
    drag.cards.forEach((card, i) => this.art.draw(ctx, card.imageName, x, y + i * L.stackGap));
    ctx.restore();
  }

  // ─── 카드 그리기 ──────────────────────────────────────────────────────

  /** 놓여 있는 카드. 방금 닿았으면 눌렸다가 돌아온다. */
  private _drawCard(card: Card, x: number, y: number, t = -1): void {
    const b = t >= 0 ? this.bounces.get(cardKey(card)) : undefined;   // 끝난 것은 render() 가 미리 지웠다
    if (!b) { this.art.draw(this.ctx, card.imageName, x, y); return; }
    this._drawScaled(card.imageName, x, y, 1 - squash((t - b.t0) / BOUNCE_MS, b.amp));
  }

  private _drawScaled(name: string, x: number, y: number, k: number): void {
    const { ctx } = this, { cardW, cardH } = this.layout;
    ctx.save();
    ctx.translate(x + cardW / 2, y + cardH / 2);
    ctx.scale(k, k);
    this.art.draw(ctx, name, -cardW / 2, -cardH / 2);
    ctx.restore();
  }

  private _drawFlight(f: Flight, t: number): void {
    const { ctx } = this, { cardW, cardH } = this.layout, p = poseOf(f, t);
    if (p.lift > 0.02) {
      ctx.fillStyle = `rgba(0,0,0,${0.28 * p.lift})`;
      ctx.beginPath();
      ctx.roundRect(p.x + cardW * 0.1 * p.lift, p.y + cardH * 0.12 * p.lift, cardW, cardH, cardW * 0.08);
      ctx.fill();
    }
    this._drawScaled(f.card.imageName, p.x, p.y - cardH * 0.06 * p.lift, 1 + 0.12 * p.lift);
  }

  /** 자국과 불티. 빛을 더해 그린다. */
  private _drawImpacts(t: number): void {
    if (!this.marks.length && !this.sparks.length) return;
    const { ctx } = this, { cardW, cardH } = this.layout;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    this.marks = this.marks.filter(m => t < m.t0 + markMs(m.s));
    for (const m of this.marks) {
      const p = (t - m.t0) / markMs(m.s), w = cardW * markScale(m.s) * (0.7 + 0.3 * p);
      ctx.globalAlpha = (m.s === 0 ? 0.22 : 0.45) * (1 - p);
      ctx.drawImage(this._glowSprite(), m.x - w / 2, m.y - w / 2, w, w);
    }
    this.sparks = this.sparks.filter(s => t < s.t0 + s.ms);
    for (const s of this.sparks) {
      const e = (t - s.t0) / 1000, p = (t - s.t0) / s.ms;
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = s.hue;
      ctx.beginPath();
      // 카드 한가운데가 아니라 가장자리에서 튀어나오게, 처음 거리를 카드 반쪽만큼 준다.
      const d = Math.hypot(s.vx, s.vy) || 1;
      ctx.arc(s.x + s.vx * e + s.vx / d * cardW * 0.45, s.y + s.vy * e + 210 * e * e + s.vy / d * cardH * 0.45, s.r * (1 - p * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private _glowSprite(): HTMLCanvasElement {
    if (this.glow) return this.glow;
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,240,190,1)'); r.addColorStop(0.35, 'rgba(255,220,130,0.55)'); r.addColorStop(1, 'rgba(255,200,90,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return this.glow = c;
  }

  /** 빈 자리. mark: 무늬 글자(c d h s), 'free'(프리셀), ''(줄) */
  private _drawSlot(x: number, y: number, mark: string): void {
    const { ctx } = this, { cardW: w, cardH: h } = this.layout;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, w - 2, h - 2, w * 0.075);
    ctx.fillStyle = 'rgba(0,0,0,0.26)'; ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.32)'; ctx.lineWidth = 1.5;
    if (mark === 'free') ctx.setLineDash([w * 0.09, w * 0.06]);        // 잠깐 두는 자리는 점선
    ctx.stroke();
    if (mark && mark !== 'free') {
      ctx.translate(x + w / 2, y + h / 2);
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      drawSuit(ctx, mark, w * 0.5);
    }
    ctx.restore();
  }

  private _drawSelectHighlight(b: CardRect): void {
    const { ctx } = this;
    ctx.save();
    ctx.strokeStyle = this.accent;
    ctx.beginPath(); ctx.roundRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6, b.w * 0.09);
    ctx.globalAlpha = 0.35; ctx.lineWidth = 9; ctx.stroke();
    ctx.globalAlpha = 1;    ctx.lineWidth = 3; ctx.stroke();
    ctx.restore();
  }

  // ─── Ctrl 키 오버레이 ──────────────────────────────────────────────────

  /** Ctrl 을 누르는 동안 덱마다 글쇠를 보인다. */
  private _drawKeyOverlay(game: FreecellGame): void {
    const { ctx } = this, L = this.layout;
    const size = Math.max(18, Math.floor(L.cardW * 0.32)), font = Math.max(12, Math.floor(size * 0.6));
    const pill = (text: string, cx: number, cy: number, w: number, h: number, px: number): void => {
      ctx.beginPath(); ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 7);
      ctx.fillStyle = 'rgba(14,16,26,0.88)'; ctx.fill();
      ctx.strokeStyle = this.accent; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = this.accent; ctx.font = `700 ${px}px system-ui, sans-serif`;
      ctx.fillText(text, cx, cy + px * 0.05);
    };
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, L.W, L.H);
    for (let d = 0; d < TOTAL_DECKS; d++) {
      const b = this._deckBox(d as DeckIndex, game);
      pill(DECK_KEYS[d], b.x + b.w / 2, b.y + b.h / 2, Math.min(L.cardW, size * 1.8), size * 1.4, font);
    }
    // 아래의 풀이. 좁으면 두 줄로 나눈다.
    const all = ['QWER 올리는 칸', 'UIOP 프리셀', '1~8 줄', 'Enter 올리기'], px = 13;
    const rows = L.W < 480 ? [all.slice(0, 2), all.slice(2)] : [all];
    ctx.font = `700 ${px}px system-ui, sans-serif`;
    rows.map(r => r.join('   ')).forEach((text, i) =>
      pill(text, L.W / 2, L.H - 18 - (rows.length - 1 - i) * 30, ctx.measureText(text).width + 24, 26, px));
    ctx.restore();
  }

  // ── 끝의 연출 (endings.ts) ────────────────────────────────────────────

  /** 판에 놓인 카드를 아래에 깔린 것부터 모은다. */
  private _cardsOf(game: FreecellGame, from: number, to: number): EndCard[] {
    const out: EndCard[] = [];
    for (let d = from; d <= to; d++) {
      game.getDeck(d as DeckIndex).toArray().forEach((card, i) => {
        const { x, y } = this.getCardRect(d as DeckIndex, i, game);
        out.push({ card, x, y });
      });
    }
    return out;
  }

  private _stage(): Stage {
    const { W, H, cardW, cardH } = this.layout;
    return { W, H, cardW, cardH, dpr: window.devicePixelRatio || 1 };
  }

  private _startEnding(make: () => Ending, onComplete: () => void): void {
    if (!this.fx) { onComplete(); return; }
    this._ending = make();
    this._endingTime = 0; this._endingBeat = 0; this._lastFrameTime = 0;
    this._effectDone = onComplete;
  }

  /** 이겼을 때. onComplete 는 결과를 보여도 되는 때에 한 번 불린다. */
  startWinEffect(game: FreecellGame, onComplete: () => void = () => {}): void {
    this._startEnding(() => new Fountain(this._cardsOf(game, DeckIndex.Found1, DeckIndex.Found4), this._stage()), onComplete);
  }

  /** 포기: 판 위의 모든 카드가 탄다. 연출 동안은 판을 그리지 않으므로 빠지는 카드가 없어야 한다. */
  startFailEffect(game: FreecellGame, onComplete: () => void = () => {}): void {
    this._startEnding(() => new Burn(this._cardsOf(game, 0, TOTAL_DECKS - 1), this._stage()), onComplete);
  }

  /** 불타는 연출에 쓸 그림을 미리 굽는다. */
  prepareBurn(): void { if (this.fx) Burn.prepare(); }

  /** 다시 하기: 모든 카드를 한 더미로 걷는다. */
  startSweepEffect(game: FreecellGame, onComplete: () => void = () => {}): void {
    this._startEnding(() => new Sweep(this._cardsOf(game, 0, TOTAL_DECKS - 1), this._stage()), onComplete);
  }

  /** 연출을 dt 초만큼 진행하고 그린다. */
  private _stepEnding(dt: number): void {
    const e = this._ending!;
    const t = this._endingTime += dt;
    while (this._endingBeat < e.beats.length && e.beats[this._endingBeat].at <= t) {
      const { beat, n } = e.beats[this._endingBeat++];
      this.onBeat(beat, n);
    }
    if (t < e.end) e.draw(this.ctx, this.art, t);
    if (t >= e.ready && this._effectDone) {
      const done = this._effectDone;
      this._effectDone = null;
      done();
    }
    // done() 이 새 판을 시작했으면 이 연출은 이미 버려졌다.
    if (t >= e.end && this._ending === e) { this._ending = null; this._gone = true; }
  }

  get isAnimating(): boolean { return this._ending !== null || this.flights.size > 0; }
  get ending(): Ending | null { return this._ending; }
}
