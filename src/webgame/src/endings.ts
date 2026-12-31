/**
 * endings.ts - 끝의 연출 셋: 이겼을 때(Fountain), 포기(Burn), 다시 하기(Sweep).
 *
 * 카드의 자리를 프레임마다 더해 가지 않고 "시각 t 의 모습"을 식으로 바로 구한다.
 * 그래서 화면 갱신이 느리거나 건너뛰어도 길이와 궤적이 같고, 잔상은 조금 앞선 시각의 모습을 또 그리면 된다.
 * 속도는 모두 화면 크기에 맞춘다: 전화기에서도 카드가 옆으로 새지 않고 판을 채운다.
 */
import type { Card } from './card.js';
import type { CardArt } from './cardart.js';
import { SUIT_PATHS } from './suits.js';

/** 연출이 시작될 때의 카드. 배열의 순서는 아래에 깔린 것부터다. */
export interface EndCard { card: Card; x: number; y: number }
export interface Stage { W: number; H: number; cardW: number; cardH: number; dpr: number }
/** 소리와 진동을 맞출 순간. 그리는 쪽은 소리를 모른다. */
export type Beat = 'bounce' | 'gather' | 'burst' | 'burn' | 'sweep';

/** 끝의 연출 하나. 시각은 모두 시작부터의 초다. */
export interface Ending {
  /** 결과로 넘어가도 되는 때 */
  readonly ready: number;
  /** 더 그릴 것이 없는 때. ready 보다 늦으면 남은 것이 결과 창 뒤에서 마저 돈다. */
  readonly end: number;
  /** 소리를 낼 순간들 (이른 것부터). n 은 몇 번째인지로, 음의 높이에 쓴다. */
  readonly beats: ReadonlyArray<{ at: number; beat: Beat; n: number }>;
  draw(ctx: CanvasRenderingContext2D, art: CardArt, t: number): void;
}

const TAU = Math.PI * 2;
const clamp = (v: number): number => v < 0 ? 0 : v > 1 ? 1 : v;
const smooth = (v: number): number => { const p = clamp(v); return p * p * (3 - 2 * p); };
const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;
/** 0…1 의 흩어진 값. 같은 n 이면 늘 같다: 연출을 식으로 구하려면 난수도 다시 구할 수 있어야 한다. */
const hash = (n: number): number => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

/** 가운데가 (x, y) 인 카드를 돌리고 늘려 그린다. */
function drawAt(ctx: CanvasRenderingContext2D, art: CardArt, s: Stage, name: string, x: number, y: number, angle: number, sx: number, sy = sx): void {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(angle); ctx.scale(sx, sy);
  art.draw(ctx, name, -s.cardW / 2, -s.cardH / 2);
  ctx.restore();
}

// ─── 이겼을 때: 분수 → 고리 → 폭발 ────────────────────────────────────────────

const LAUNCH_GAP = 0.028;           // 한 장이 뜨고 다음 장이 뜰 때까지
const GATHER = 2.05, GATHER_EACH = 0.5, GATHER_SPREAD = 0.3;
const COLLAPSE = 3.3, BURST = 3.55; // 고리가 오므라들고, 터진다
const TRAIL = [0.075, 0.05, 0.025];
const PAPER = ['#f7c948', '#e5484d', '#4cc38a', '#5aa9ff', '#ffffff', '#c98bff'];

interface Pose { x: number; y: number; angle: number; squash: number }
interface Jet { x0: number; y0: number; t0: number; fall: number; vx1: number; vx2: number; spin: number; ring: number; name: string; order: number }

/**
 * 던져진 카드의 모습. 처음에는 제자리에서 바닥까지 떨어지고, 그 뒤로는 바닥에서 솟았다 떨어지기를 되풀이한다.
 * 옆벽에서는 거울처럼 되돌아온다: 자리를 (폭 × 2) 로 접으면 튕긴 횟수를 세지 않아도 된다.
 */
export function jetPose(j: Jet, s: Stage, g: number, t: number): Pose {
  const floor = s.H - s.cardH / 2, half = s.cardW / 2, span = s.W - s.cardW;
  const e = Math.max(0, t - j.t0);
  let y: number, x: number, squash = 0;
  if (e < j.fall) {
    y = j.y0 + g * e * e / 2;
    x = j.x0 + j.vx1 * e;
  } else {
    // 튕길 때마다 솟는 높이가 0.55배가 된다. 높이 h 를 다녀오는 데는 2√(2h/g) 가 걸린다.
    let rest = e - j.fall, h = (s.H - s.cardH) * 0.62, air = 2 * Math.sqrt(2 * h / g);
    for (let k = 0; k < 3 && rest > air; k++) { rest -= air; h *= 0.55; air = 2 * Math.sqrt(2 * h / g); }
    rest = Math.min(rest, air);
    y = floor - (Math.sqrt(2 * g * h) * rest - g * rest * rest / 2);
    x = j.x0 + j.vx1 * j.fall + j.vx2 * (e - j.fall);
    squash = Math.max(0, 1 - rest / 0.09) * 0.22;
  }
  const m = (((x - half) % (2 * span)) + 2 * span) % (2 * span);
  return { x: half + (m > span ? 2 * span - m : m), y, angle: j.spin * e, squash };
}

export class Fountain implements Ending {
  readonly ready = 4.5;
  readonly end = 5.9;
  readonly beats: Array<{ at: number; beat: Beat; n: number }> = [];
  private readonly jets: Jet[];
  private readonly g: number;
  private readonly cx: number; private readonly cy: number;
  private readonly radius: number; private readonly ringScale: number;
  private readonly paper: Array<{ a: number; v: number; w: number; hue: string; suit: Path2D | null; seed: number }>;

  /** cards: 올리는 칸에 쌓인 카드 (아래에 깔린 것부터) */
  constructor(cards: EndCard[], private readonly s: Stage) {
    const { W, H, cardW, cardH } = s, floor = H - cardH / 2;
    this.g = 2 * (H * 0.8) / 0.32;                                   // 화면 높이의 8할을 0.57초에 떨어지는 세기
    // 높은 숫자부터 네 무늬를 번갈아 던진다.
    const order = cards.map((_, i) => i).sort((a, b) => cards[b].card.number - cards[a].card.number || cards[a].card.figure - cards[b].card.figure);
    this.jets = order.map((i, k) => {
      const c = cards[i], x0 = c.x + cardW / 2, y0 = c.y + cardH / 2;
      const fall = Math.max(0.12, Math.sqrt(2 * Math.max(0, floor - y0) / this.g));
      // 처음 닿는 자리가 바닥을 좌우로 훑는다: 무작위가 아니라 부채처럼 펴진다.
      const sweep = Math.sin(k * TAU / 18), land = cardW / 2 + (W - cardW) * (0.5 + 0.46 * sweep);
      return {
        x0, y0, t0: k * LAUNCH_GAP, fall, vx1: (land - x0) / fall, vx2: Math.cos(k * TAU / 18 + 0.6) * W * 0.32,
        spin: (sweep >= 0 ? 1 : -1) * (1.6 + hash(k) * 1.4),
        ring: (c.card.figure - 1) * 13 + c.card.number - 1, name: c.card.imageName, order: k,
      };
    });
    const side = Math.min(W, H);
    this.cx = W / 2; this.cy = H / 2;
    this.ringScale = Math.min(1, side * 0.26 / cardH);
    this.radius = side * 0.47 - cardH * this.ringScale / 2;
    // 바닥에 닿는 소리는 촘촘하면 뭉개진다: 0.08초보다 가까운 것은 거른다.
    let last = -1, n = 0;
    for (const j of this.jets) {
      const at = j.t0 + j.fall;
      if (at - last >= 0.08 && at < GATHER) { this.beats.push({ at, beat: 'bounce', n: n++ }); last = at; }
    }
    this.beats.push({ at: GATHER, beat: 'gather', n: 0 }, { at: BURST, beat: 'burst', n: 0 });
    const suits = Object.values(SUIT_PATHS);
    this.paper = Array.from({ length: 96 }, (_, i) => ({
      a: hash(i) * TAU, v: 0.35 + hash(i + 200) * 0.95, w: 5 + hash(i + 400) * 5,
      hue: PAPER[i % PAPER.length], suit: i % 3 === 0 ? new Path2D(suits[i % suits.length]) : null, seed: hash(i + 600),
    }));
  }

  /** 고리의 각도. 점점 빨라진다. */
  private turn(t: number): number { const e = Math.max(0, t - GATHER); return e * 0.8 + e * e * e * 1.25; }

  draw(ctx: CanvasRenderingContext2D, art: CardArt, t: number): void {
    if (t < BURST) this.drawCards(ctx, art, t); else this.drawBurst(ctx, art, t - BURST);
  }

  private drawCards(ctx: CanvasRenderingContext2D, art: CardArt, t: number): void {
    const { s } = this;
    // 아직 던지지 않은 카드는 제자리에. 늦게 던질 것이 아래에 깔려 있다.
    for (let k = this.jets.length - 1; k >= 0; k--) {
      const j = this.jets[k];
      if (t < j.t0) art.draw(ctx, j.name, j.x0 - s.cardW / 2, j.y0 - s.cardH / 2);
    }
    const inRing: Array<{ j: Jet; p: number }> = [];
    for (const j of this.jets) {
      if (t < j.t0) continue;
      const from = GATHER + GATHER_SPREAD * j.order / this.jets.length;
      if (t >= from) { inRing.push({ j, p: smooth((t - from) / GATHER_EACH) }); continue; }
      TRAIL.forEach((back, i) => {
        if (t - back < j.t0) return;
        const q = jetPose(j, s, this.g, t - back);
        ctx.globalAlpha = 0.1 + 0.08 * i;
        drawAt(ctx, art, s, j.name, q.x, q.y, q.angle, 1);
      });
      ctx.globalAlpha = 1;
      const q = jetPose(j, s, this.g, t);
      drawAt(ctx, art, s, j.name, q.x, q.y + s.cardH * q.squash / 2, q.angle, 1 + q.squash * 0.5, 1 - q.squash);
    }
    // 고리: 무늬와 숫자의 차례로 서서 돈다. 터지기 직전에 안으로 오므라든다.
    inRing.sort((a, b) => a.j.ring - b.j.ring);
    const shut = clamp((t - COLLAPSE) / (BURST - COLLAPSE)), r = this.radius * (1 - 0.82 * shut * shut), turn = this.turn(t);
    for (const { j, p } of inRing) {
      const from = GATHER + GATHER_SPREAD * j.order / this.jets.length;
      const q = p < 1 ? jetPose(j, s, this.g, Math.min(t, from)) : null, a = j.ring * TAU / 52 + turn - Math.PI / 2;
      const x = this.cx + Math.cos(a) * r, y = this.cy + Math.sin(a) * r, k = this.ringScale * (1 - 0.35 * shut);
      if (!q) { drawAt(ctx, art, s, j.name, x, y, a + Math.PI / 2, k); continue; }
      // 도는 방향으로 휘어 들어오게, 가까운 쪽으로 각도를 맞춘다.
      const to = a + Math.PI / 2, near = to + Math.round((q.angle - to) / TAU) * TAU;
      drawAt(ctx, art, s, j.name, lerp(q.x, x, p), lerp(q.y, y, p), lerp(q.angle, near, p), lerp(1, k, p));
    }
  }

  /** 카드는 사방으로 날아가고 꽃종이가 내린다. e: 터진 뒤의 초 */
  private drawBurst(ctx: CanvasRenderingContext2D, art: CardArt, e: number): void {
    const { s } = this, reach = Math.hypot(s.W, s.H), out = this.radius * 0.18 + reach * (0.9 * e + 1.1 * e * e);
    if (out < reach * 0.5 + s.cardH) {
      for (const j of this.jets) {
        const a = j.ring * TAU / 52 + this.turn(BURST) - Math.PI / 2 + e * 1.2;
        drawAt(ctx, art, s, j.name, this.cx + Math.cos(a) * out, this.cy + Math.sin(a) * out, a + Math.PI / 2 + e * 5 * (j.ring % 2 ? 1 : -1), this.ringScale * lerp(0.65, 1.1, clamp(e / 0.35)));
      }
    }
    if (e < 0.22) {                                                   // 터지는 순간의 빛
      const g = ctx.createRadialGradient(this.cx, this.cy, 0, this.cx, this.cy, reach * 0.55);
      g.addColorStop(0, `rgba(255,250,225,${0.85 * (1 - e / 0.22)})`); g.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s.W, s.H);
    }
    // 꽃종이: 공기에 막혀 금방 느려지고, 나풀거리며 내린다.
    const push = 1 - Math.exp(-3.2 * e), life = this.end - BURST, unit = Math.max(1, Math.min(s.W, s.H) / 520);
    for (const p of this.paper) {
      const x = this.cx + Math.cos(p.a) * p.v * push * s.W * 0.56 + Math.sin(e * 3 + p.seed * TAU) * 14 * e;
      const y = this.cy + Math.sin(p.a) * p.v * push * s.H * 0.5 - s.H * 0.12 * push + s.H * (0.05 + 0.09 * p.seed) * e * e;
      ctx.save();
      ctx.globalAlpha = clamp((life - e) / 0.5);
      ctx.translate(x, y); ctx.rotate(p.seed * TAU + e * (p.seed - 0.5) * 9);
      ctx.scale(unit * Math.cos(e * (4 + p.seed * 5) + p.seed * TAU), unit);   // 팔랑팔랑 뒤집힌다
      ctx.fillStyle = p.hue;
      if (p.suit) { ctx.scale(p.w / 42, p.w / 42); ctx.fill(p.suit); } else ctx.fillRect(-p.w / 2, -p.w * 0.32, p.w, p.w * 0.64);
      ctx.restore();
    }
  }
}

// ─── 포기: 아래에서 불이 붙어 판 전체로 번진다 ─────────────────────────────────

const BURN_FROM = 0.08, BURN_MS = 1.55;        // 불이 붙는 때와, 끝까지 번지는 데 걸리는 시간(초)
const CELLS = 36000;                            // 타는 모양을 셈하는 점의 수 (화면 크기와 상관없이 비슷하게)
const ASHES = 150;

/** 부드러운 얼룩(값 노이즈 세 겹). 0…1. 난수표를 찾아보기만 하므로 수만 점도 몇 밀리초다. */
const table = Float32Array.from({ length: 4096 }, (_, i) => hash(i));
function noise(x: number, y: number): number {
  let sum = 0, amp = 0.55;
  for (let o = 0; o < 3; o++, x = x * 2.1 + 19, y = y * 2.1 + 7, amp *= 0.5) {
    const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j);
    const a = (j & 63) << 6, b = ((j + 1) & 63) << 6, l = i & 63, r = (i + 1) & 63;
    sum += amp * lerp(lerp(table[a | l], table[a | r], u), lerp(table[b | l], table[b | r], u), v);
  }
  return sum / 0.9625;
}

const canvasOf = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas'); c.width = Math.max(1, w); c.height = Math.max(1, h);
  return [c, c.getContext('2d')!];
};

const FW = 48, FH = 96, FLAMES = 4;
let flames: HTMLCanvasElement | null = null;
/**
 * 불꽃 네 가지를 한 장에 굽는다. 밑은 넓고 흐려서 이웃과 이어지고, 위로 갈수록 가늘게 흔들리며 붉어진다.
 * 흰 카드 위에서도 보여야 하므로 빛을 더하지 않고 색으로 덮어 그린다.
 */
function flameSheet(): HTMLCanvasElement {
  if (flames) return flames;
  const [c, g] = canvasOf(FW * FLAMES, FH), img = g.createImageData(FW * FLAMES, FH);
  for (let k = 0; k < FLAMES; k++) for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    const v = 1 - (y + 0.5) / FH;                                     // 0 밑 … 1 끝
    const bend = (noise(v * 3 + k * 9, k * 5.3) - 0.5) * 0.9 * v, u = ((x + 0.5) / FW - 0.5) * 2 - bend;
    const wide = 0.92 * Math.pow(1 - v, 0.75), body = clamp(1 - Math.abs(u) / Math.max(0.02, wide));
    const heat = body * (1.25 - v) * (0.75 + 0.5 * noise(u * 2 + k * 11, v * 4)) * smooth(v / 0.16), o = (y * FW * FLAMES + k * FW + x) * 4;
    // 식은 곳부터: 투명 → 붉음 → 주황 → 노랑 → 흰빛
    img.data[o] = 255 * clamp(0.75 + heat * 1.2);
    img.data[o + 1] = 255 * clamp(heat * 1.55 - 0.02);
    img.data[o + 2] = 255 * clamp(heat * 2.2 - 1.15);
    img.data[o + 3] = 255 * smooth(heat / 0.62);
  }
  g.putImageData(img, 0, 0);
  return flames = c;
}

/** 불이 닿을 때까지 남은 시간 d 에 따른 색을 미리 풀어 둔 표. 점마다 갈래를 타지 않고 한 번에 네 바이트를 쓴다. */
const HEATS = 512, HEAT_FROM = -0.012, HEAT_TO = 0.172;
let heats: { edge: Uint32Array; hole: Uint32Array } | null = null;
function heatTable(): { edge: Uint32Array; hole: Uint32Array } {
  if (heats) return heats;
  const edge = new Uint8ClampedArray(HEATS * 4), hole = new Uint8ClampedArray(HEATS * 4);
  for (let q = 0; q < HEATS; q++) {
    const d = HEAT_FROM + (q + 0.5) / HEATS * (HEAT_TO - HEAT_FROM);
    hole[q * 4 + 3] = 255 * clamp(0.5 - d / 0.014);
    // 불에 가까운 쪽부터: 노란 불씨 → 주황 → 숯 → 옅은 갈색 → 멀쩡함
    edge.set(d < 0.012 ? [255, 232, 140, 255] : d < 0.028 ? [255, 122, 20, 255] : d < 0.065 ? [40, 17, 9, 242]
      : [92, 48, 18, 215 * clamp(1 - (d - 0.065) / 0.105)], q * 4);
  }
  return heats = { edge: new Uint32Array(edge.buffer), hole: new Uint32Array(hole.buffer) };
}

/**
 * 판의 점마다 "불이 닿는 때"(0…1)를 정해 둔다. 불씨에서 먼 만큼 늦고 얼룩으로 들쭉날쭉하다.
 * 시각 p 의 모습은 그 값과 p 의 차이만으로 정해진다: 지났으면 뚫린 구멍, 막 닿았으면 불씨, 조금 뒤면 그을음.
 * 카드가 몇 장이든 한 프레임에 점 CELLS 개와 그림 네 번이라, 카드마다 태우는 것보다 가볍다.
 */
export class Burn implements Ending {
  readonly ready = BURN_FROM + BURN_MS + 0.15;
  readonly end = this.ready + 0.5;                                    // 재와 불티가 마저 사라진다
  readonly beats: Array<{ at: number; beat: Beat; n: number }> = [{ at: 0, beat: 'burn', n: 0 }];

  /** 카드가 놓인 네모(그림자까지)와, 점 하나의 크기와 개수 */
  private readonly box: { x: number; y: number; w: number; h: number };
  private readonly cell: number; private readonly cols: number; private readonly rows: number;
  private readonly when: Float32Array;
  private readonly fx: number; private readonly fy: number;
  private readonly ash: Array<{ x: number; y: number; born: number; r: number; dark: boolean }>;
  /** 카드를 모두 그려 둔 판, 태워서 찍을 판, 그을음과 구멍의 작은 그림 */
  private whole: HTMLCanvasElement | null = null;
  private work!: CanvasRenderingContext2D;
  private edge!: CanvasRenderingContext2D; private hole!: CanvasRenderingContext2D;
  private edgePx!: ImageData; private holePx!: ImageData;

  /** 불꽃 그림을 미리 굽는다. 포기할지 묻는 동안 부르면 불이 붙는 순간에 멈칫하지 않는다. */
  static prepare(): void { flameSheet(); heatTable(); }

  constructor(readonly cards: EndCard[], private readonly s: Stage) {
    const { cardW: w, cardH: h } = s, m = w * 0.1;
    const x0 = Math.min(s.W, ...cards.map(c => c.x)) - m, y0 = Math.min(s.H, ...cards.map(c => c.y)) - m;
    const x1 = Math.max(x0 + 1, ...cards.map(c => c.x + w + m)), y1 = Math.max(y0 + 1, ...cards.map(c => c.y + h + m));
    this.box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    this.cell = Math.max(2, Math.sqrt(this.box.w * this.box.h / CELLS));
    this.cols = Math.ceil(this.box.w / this.cell); this.rows = Math.ceil(this.box.h / this.cell);
    this.fx = (x0 + x1) / 2; this.fy = y1;
    // 불씨는 맨 아래 한가운데. 위로는 빠르고 옆으로는 조금 더디게 번진다.
    this.when = new Float32Array(this.cols * this.rows);
    let lo = Infinity, hi = 0;
    for (let j = 0, i = 0; j < this.rows; j++) for (let k = 0; k < this.cols; k++, i++) {
      const x = x0 + (k + 0.5) * this.cell, y = y0 + (j + 0.5) * this.cell;
      const v = this.when[i] = Math.hypot((x - this.fx) * 0.55, y - this.fy) / h + 1.15 * noise(x / w * 1.5, y / w * 1.5);
      if (v < lo) lo = v;
    }
    // 카드가 있는 곳 가운데 가장 늦은 때를 1 로 삼는다: 빈 곳이 타기를 기다리지 않게.
    for (const c of cards) for (let y = c.y; y <= c.y + h; y += h / 6) for (let x = c.x; x <= c.x + w; x += w / 4) hi = Math.max(hi, this.when[this.index(x, y)]);
    const range = Math.max(1e-6, hi - lo);
    for (let i = 0; i < this.when.length; i++) this.when[i] = (this.when[i] - lo) / range;
    // 재와 불티는 카드 위의 아무 자리에서, 불이 그곳을 지날 때 떠오른다.
    this.ash = cards.length ? Array.from({ length: ASHES }, (_, i) => {
      const c = cards[Math.floor(hash(i + 7) * cards.length)], x = c.x + w * hash(i + 211), y = c.y + h * hash(i + 431);
      return { x, y, born: BURN_FROM + BURN_MS * Math.min(1, this.when[this.index(x, y)]), r: hash(i + 877), dark: i % 2 === 1 };
    }) : [];
  }

  private index(x: number, y: number): number {
    const k = Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.box.x) / this.cell)));
    return Math.min(this.rows - 1, Math.max(0, Math.floor((y - this.box.y) / this.cell))) * this.cols + k;
  }

  /** 처음 그릴 때 한 번: 카드를 모두 한 판에 그려 둔다. 화면이 아주 촘촘해도 두 배까지만 한다. */
  private open(art: CardArt): void {
    const { box: b, s } = this, k = Math.min(2, s.dpr), w = Math.ceil(b.w * k), h = Math.ceil(b.h * k);
    const [whole, g] = canvasOf(w, h);
    g.setTransform(k, 0, 0, k, -b.x * k, -b.y * k);
    for (const c of this.cards) art.draw(g, c.card.imageName, c.x, c.y);
    this.whole = whole;
    this.work = canvasOf(w, h)[1];
    this.edge = canvasOf(this.cols, this.rows)[1]; this.hole = canvasOf(this.cols, this.rows)[1];
    this.edgePx = this.edge.createImageData(this.cols, this.rows); this.holePx = this.hole.createImageData(this.cols, this.rows);
  }

  draw(ctx: CanvasRenderingContext2D, art: CardArt, t: number): void {
    if (!this.cards.length) return;
    if (!this.whole) this.open(art);
    const { s, box: b } = this, p = (t - BURN_FROM) / BURN_MS;
    // 불빛이 판을 물들인다.
    const glow = smooth(t / 0.4) * smooth((this.ready - t) / 0.5);
    if (glow > 0) {
      const g = ctx.createRadialGradient(this.fx, this.fy - b.h * 0.4, 0, this.fx, this.fy - b.h * 0.4, Math.max(s.W, s.H) * 0.75);
      g.addColorStop(0, `rgba(255,120,30,${0.36 * glow * (0.92 + 0.08 * Math.sin(t * 31))})`); g.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s.W, s.H);
    }
    if (p < 1.14) {
      this.char(p);
      ctx.drawImage(this.work.canvas, b.x, b.y, b.w, b.h);
      this.drawFlames(ctx, p, t);
    }
    this.drawAsh(ctx, t);
  }

  /** 카드 판에 그을음과 불씨를 덧칠하고(카드가 있는 곳에만) 다 탄 곳을 뚫는다. */
  private char(p: number): void {
    const { when } = this, e = new Uint32Array(this.edgePx.data.buffer), h = new Uint32Array(this.holePx.data.buffer), w = this.work, c = w.canvas;
    const { edge, hole } = heatTable(), k = HEATS / (HEAT_TO - HEAT_FROM), from = p + HEAT_FROM;
    for (let i = 0; i < when.length; i++) {
      let q = ((when[i] - from) * k) | 0;
      if (q < 0) q = 0; else if (q >= HEATS) q = HEATS - 1;
      e[i] = edge[q]; h[i] = hole[q];
    }
    this.edge.putImageData(this.edgePx, 0, 0); this.hole.putImageData(this.holePx, 0, 0);
    w.globalCompositeOperation = 'copy';            w.drawImage(this.whole!, 0, 0);
    w.globalCompositeOperation = 'source-atop';     w.drawImage(this.edge.canvas, 0, 0, c.width, c.height);
    w.globalCompositeOperation = 'destination-out'; w.drawImage(this.hole.canvas, 0, 0, c.width, c.height);
  }

  /**
   * 타는 자리를 따라 선 불길. 카드가 있는 세로줄마다 아직 남은 맨 아래 자리를 찾아 그 위에 불꽃을 세운다.
   * 크고 붉은 것을 먼저, 작고 밝은 것을 나중에 겹쳐 한 덩어리로 보이게 한다.
   */
  private drawFlames(ctx: CanvasRenderingContext2D, p: number, t: number): void {
    const { s, box: b, cell } = this, sheet = flameSheet(), step = s.cardW / 6, power = smooth(p / 0.12);
    const roots: Array<{ x: number; y: number; k: number; size: number }> = [];
    const spans = new Map<number, Array<[number, number]>>();          // 세로줄(카드의 x)마다 카드가 덮은 높이
    for (const c of this.cards) {
      const list = spans.get(c.x) ?? [];
      list.push([c.y, c.y + s.cardH]); spans.set(c.x, list);
    }
    for (const [x0, list] of spans) for (let i = 0; i < 6; i++) {
      const x = x0 + (i + 0.5) * step, k = Math.min(this.cols - 1, Math.floor((x - b.x) / cell));
      let y = -1, size = 1, left = false;
      for (const [top, bottom] of list) for (let v = bottom - 1; v > Math.max(top, y); v -= cell) {
        const d = this.when[Math.min(this.rows - 1, Math.floor((v - b.y) / cell)) * this.cols + k] - p;
        if (d > 0) { left = true; if (d < 0.05) y = v; break; }        // 남은 맨 아래가 불에 닿아 있을 때만
      }
      if (!left) {                                                     // 다 탄 줄은 꼭대기에서 잦아들며 꺼진다
        const top = Math.min(...list.map(l => l[0]));
        size = 1 - (p - this.when[this.index(x, top + 1)]) / 0.13;
        if (size > 0 && size <= 1) y = top + 2;
      }
      if (y >= 0) roots.push({ x, y, k: Math.round(x0) * 7 + i, size });
    }
    for (const [size, wide, alpha, sink] of [[1.15, 0.7, 0.75, 0.12], [0.7, 0.46, 1, 0.1]] as const) for (const r of roots) {
      // 무작위로 깜빡이지 않고, 자리마다 빠르기가 다른 물결로 일렁인다.
      const beat = 0.68 + 0.22 * Math.sin(t * 15 + r.k * 2.1) + 0.16 * Math.sin(t * 27 + r.k * 4.7);
      const h = s.cardH * size * beat * power * r.size, w = s.cardW * wide * Math.sqrt(r.size), sway = Math.sin(t * 9 + r.k) * s.cardW * 0.05;
      const frame = (Math.floor(t * 12) + r.k * 3) % FLAMES;
      ctx.globalAlpha = alpha;
      ctx.drawImage(sheet, frame * FW, 0, FW, FH, r.x - w / 2 + sway, r.y - h * (1 - sink), w, h);
    }
    ctx.globalAlpha = 1;
  }

  /** 불티(밝은 점)와 재(검은 조각) */
  private drawAsh(ctx: CanvasRenderingContext2D, t: number): void {
    const { cardW, cardH } = this.s;
    for (const f of this.ash) {
      const a = (t - f.born) / (0.5 + 0.3 * f.r);
      if (a <= 0 || a >= 1) continue;
      const x = f.x + Math.sin(a * 5 + f.r * TAU) * cardW * 0.25, y = f.y - cardH * (0.5 + 1.1 * f.r) * a * (2 - a);
      const z = Math.max(1.5, cardW * (f.dark ? 0.075 : 0.045)) * (1 - 0.4 * a);
      ctx.globalAlpha = (1 - a) * (f.dark ? 0.8 : 1);
      ctx.fillStyle = f.dark ? '#2b2320' : a < 0.4 ? '#ffd968' : '#ff8a2a';
      ctx.fillRect(x - z / 2, y - z / 2, z, f.dark ? z * 0.6 : z);
    }
    ctx.globalAlpha = 1;
  }
}

// ─── 다시 하기: 한 더미로 걷는다 ──────────────────────────────────────────────

const SWEEP_EACH = 0.36, SWEEP_SPREAD = 0.2;

/** 카드를 화면 아래 한가운데로 걷는다. 새로 나눠 주는 카드가 나오는 바로 그 자리다. */
export class Sweep implements Ending {
  readonly ready = SWEEP_EACH + SWEEP_SPREAD;
  readonly end = this.ready;
  readonly beats: Array<{ at: number; beat: Beat; n: number }> = [{ at: 0, beat: 'sweep', n: 0 }];
  private readonly delay: number[];

  constructor(readonly cards: EndCard[], private readonly s: Stage) {
    const far = cards.map(c => Math.hypot(c.x + s.cardW / 2 - s.W / 2, s.H - c.y)), most = Math.max(1, ...far);
    this.delay = far.map(d => SWEEP_SPREAD * (1 - d / most));         // 먼 카드가 먼저 떠서 비슷하게 닿는다
  }

  draw(ctx: CanvasRenderingContext2D, art: CardArt, t: number): void {
    const { s } = this;
    this.cards.forEach((c, i) => {
      const p = clamp((t - this.delay[i]) / SWEEP_EACH);
      if (p >= 1) return;
      const e = p * p * (2 - p), x = c.x + s.cardW / 2, y = c.y + s.cardH / 2;
      drawAt(ctx, art, s, c.card.imageName, lerp(x, s.W / 2, e), lerp(y, s.H + s.cardH / 2 + 8, e), (hash(i) - 0.5) * 0.9 * Math.sin(Math.PI * p), 1);
    });
  }
}
