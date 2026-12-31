import { DeckIndex, TOTAL_DECKS } from './deck.js';
import { CardArt } from './cardart.js';
import { calcLayout, columnYs } from './layout.js';
import { Flights, cardKey, poseOf } from './flights.js';
import { BOUNCE_MS, FxClock, freezeMs, markMs, markScale, shakeAmp, shakeMs, sparkCount, squash, squashAmp, } from './feel.js';
export { calcLayout } from './layout.js';
/** 덱 번호 순서대로의 글쇠: 올리는 칸 Q W E R, 프리셀 U I O P, 여덟 줄 1~8 */
export const DECK_KEYS = 'QWERUIOP12345678';
const SPARK_COLORS = ['#ffffff', '#ffe9a8', '#ffd76a'];
const isTableau = (d) => d >= DeckIndex.Tableau1;
const isFoundation = (d) => d <= DeckIndex.Found4;
/** 한 프레임에 이펙트를 진행시키는 최대 시간 (초) */
const MAX_FRAME_DT = 1;
/**
 * 이펙트 물리 계산 한 단계의 최대 시간 (초).
 * 프레임 간격이 이보다 길면 여러 단계로 나눠 계산한다 — 한 번에 크게 건너뛰면
 * 바닥 바운스를 지나치거나 궤적이 달라지기 때문.
 */
const MAX_SIM_STEP = 1 / 30;
/** dt 를 MAX_SIM_STEP 이하의 같은 크기 단계들로 나눈다 */
function simSteps(dt) {
    const count = Math.max(1, Math.ceil(dt / MAX_SIM_STEP));
    return { count, step: dt / count };
}
// ─── Renderer ─────────────────────────────────────────────────────────────
export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.art = new CardArt();
        // 끝의 연출: 이겼을 때와 포기·다시 하기. 도는 동안 그 덱은 판에 그리지 않는다.
        this._winAnimCards = [];
        this._winSparks = [];
        this._failAnimCards = [];
        this._winAnimActive = false;
        this._failAnimating = false;
        this._effectDone = null;
        /** 끝의 연출이 쓰는 직전 프레임의 시각(ms). 0 이면 다음 프레임에서 기준만 잡는다. */
        this._lastFrameTime = 0;
        this.clock = new FxClock();
        this.flights = new Flights();
        this.bounces = new Map();
        this.marks = [];
        this.sparks = [];
        this.glow = null;
        this._idleCallbacks = [];
        /** 연출을 쓸지. 끄면 카드는 바로 놓이고 소리만 난다. */
        this.fx = true;
        this.accent = '#e6c46a';
        /** 카드가 판에 닿은 순간 (소리와 진동은 부르는 쪽이 낸다) */
        this.onLand = () => { };
        const ctx = canvas.getContext('2d');
        if (!ctx)
            throw new Error('Canvas 2D context를 얻을 수 없습니다.');
        this.ctx = ctx;
        this.layout = calcLayout(canvas.clientWidth, canvas.clientHeight);
    }
    resize() {
        const dpr = window.devicePixelRatio || 1;
        const w = this.canvas.clientWidth;
        const h = this.canvas.clientHeight;
        this.canvas.width = Math.floor(w * dpr);
        this.canvas.height = Math.floor(h * dpr);
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.layout = calcLayout(w, h);
        this.art.resize(this.layout.cardW, this.layout.cardH, dpr);
        // 날던 카드의 자리는 옛 배치의 것이다: 바로 내려놓는다.
        this._flushFlights();
    }
    getLayout() { return this.layout; }
    // ─── 자리 ─────────────────────────────────────────────────────────────
    /** 줄의 카드마다 y 좌표 */
    columnYs(deckIdx, game) {
        return columnYs(game.getDeck(deckIdx).size(), this.layout);
    }
    /** 덱의 왼쪽 위 귀퉁이. 줄이면 맨 처음 카드의 자리다. */
    _origin(d) {
        const L = this.layout;
        if (isFoundation(d))
            return { x: L.foundX[d], y: L.foundY[d] };
        if (isTableau(d))
            return { x: L.tabX[d - DeckIndex.Tableau1], y: L.tableauY };
        return { x: L.freeX[d - DeckIndex.Free1], y: L.freeY[d - DeckIndex.Free1] };
    }
    /** 덱의 특정 카드 화면 좌표 */
    getCardRect(deckIdx, cardIdx, game) {
        const { cardW: w, cardH: h } = this.layout, o = this._origin(deckIdx);
        return { x: o.x, y: isTableau(deckIdx) ? this.columnYs(deckIdx, game)[cardIdx] ?? o.y : o.y, w, h };
    }
    /** 덱의 맨 아래 y 좌표 (줄이면 맨 위 카드의 아래쪽 끝) */
    getDeckBottomY(deckIdx, game) {
        return this.getCardRect(deckIdx, game.getDeck(deckIdx).size() - 1, game).y + this.layout.cardH;
    }
    /** 지금 모든 카드가 보이는 자리. 끌고 있는 카드는 손가락의 자리, 날고 있는 카드는 나는 자리다. O(52) */
    spots(game, drag) {
        const out = new Map();
        for (let d = 0; d < TOTAL_DECKS; d++) {
            const cards = game.getDeck(d).toArray(), o = this._origin(d);
            const ys = isTableau(d) ? columnYs(cards.length, this.layout) : null;
            cards.forEach((card, i) => out.set(cardKey(card), { card, x: o.x, y: ys ? ys[i] : o.y, open: true, deck: d }));
        }
        this.flights.current(out, this.clock.now(performance.now()));
        if (drag?.isDragging) {
            drag.cards.forEach((card, i) => {
                const s = out.get(cardKey(card));
                if (s) {
                    s.x = drag.x - drag.offsetX;
                    s.y = drag.y - drag.offsetY + i * this.layout.stackGap;
                }
            });
        }
        return out;
    }
    /**
     * 나눠 주기 전: 모두 화면 아래 한가운데에 모여 있다. 나눠 주는 순서(첫 줄부터 한 장씩 돌아가며)로 담으므로,
     * 날아가는 순서도 그대로다: launch 는 뒤의 자리(after)를 차례대로 띄운다.
     */
    dealFrom(game) {
        const all = this.spots(game), L = this.layout, before = new Map(), after = new Map();
        for (let row = 0; row < 7; row++)
            for (let d = DeckIndex.Tableau1; d <= DeckIndex.Tableau8; d++) {
                const card = game.getDeck(d).get(row);
                if (!card)
                    continue;
                const key = cardKey(card);
                after.set(key, all.get(key));
                before.set(key, { card, x: (L.W - L.cardW) / 2, y: L.H + 8, open: true, deck: -1 });
            }
        return { before, after };
    }
    /** before 에서 지금 판의 자리로 카드를 날린다. */
    fly(before, game, opts) {
        // 새 판의 자리를 볼 때는 날고 있던 것의 자리가 아니라 앉을 자리를 본다.
        const t = this.clock.now(performance.now()), keep = this.flights;
        this.flights = new Flights();
        const after = this.spots(game);
        this.flights = keep;
        this.flights.launch(before, after, t, opts);
        if (!this.fx)
            this._flushFlights();
    }
    /** 끌던 카드를 놓지 못했을 때 제자리로 돌려보낸다. */
    flyHome(drag, game) {
        this.fly(this.spots(game, drag), game, { style: 'glide' });
    }
    /** 새 판을 나눠 준다. */
    deal(game, opts) {
        const { before, after } = this.dealFrom(game);
        this.flights.launch(before, after, this.clock.now(performance.now()), opts);
        if (!this.fx)
            this._flushFlights();
    }
    isFlying(card) { return this.flights.has(card); }
    /** 나는 카드가 모두 앉은 뒤에 부른다. 이미 앉아 있으면 바로. */
    whenLanded(cb) {
        if (this.flights.size === 0)
            cb();
        else
            this._idleCallbacks.push(cb);
    }
    _flushFlights() {
        const done = this.flights.landed(Infinity);
        for (const f of done)
            this.onLand(f);
        this._settled();
    }
    _settled() {
        if (this.flights.size > 0)
            return;
        for (const cb of this._idleCallbacks.splice(0))
            cb();
    }
    /** 새 판을 시작할 때: 남아 있는 연출을 모두 버린다(알림도 부르지 않는다). */
    stopEffects() {
        this.flights.clear();
        this.bounces.clear();
        this.marks = [];
        this.sparks = [];
        this._idleCallbacks = [];
        this._winAnimCards = [];
        this._winSparks = [];
        this._failAnimCards = [];
        this._winAnimActive = this._failAnimating = false;
        this._effectDone = null;
        this._lastFrameTime = 0;
    }
    /** 닿은 순간의 손맛: 눌림, 자국, 불티, 멈칫, 흔들림. */
    impact(f, stop = true) {
        if (!this.fx)
            return;
        const s = f.strength, L = this.layout, real = performance.now(), t = this.clock.now(real);
        const x = f.x1 + L.cardW / 2, y = f.y1 + L.cardH / 2;
        this.bounces.set(f.key, { t0: t, amp: squashAmp(s) });
        this.marks.push({ x, y, t0: t, s });
        for (let i = sparkCount(s); i > 0; i--) {
            const a = Math.random() * Math.PI * 2, v = 70 + Math.random() * (170 + 60 * s);
            this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, r: 1.5 + Math.random() * 2.5, t0: t, ms: 460, hue: SPARK_COLORS[i % 3] });
        }
        if (stop)
            this.clock.hitStop(freezeMs(s), real);
        // 흔들림은 합성기에 맡긴다: 캔버스를 다시 그리지 않는다.
        const a = shakeAmp(s), zoom = s === 2 ? ' scale(1.014)' : '';
        this.canvas.animate([`translate(0,0)${zoom}`, `translate(${a}px,${-a * 0.6}px)${zoom}`, `translate(${-a * 0.7}px,${a * 0.5}px)`, `translate(${a * 0.35}px,${a * 0.2}px)`, 'translate(0,0)']
            .map(transform => ({ transform })), { duration: shakeMs(s), easing: 'ease-out' });
    }
    // ─── 메인 렌더 ────────────────────────────────────────────────────────
    /** 한 장을 그린다. 다음 프레임이 더 필요하면 true. */
    render(game, drag, kbState) {
        const { ctx } = this, L = this.layout, real = performance.now();
        let t = this.clock.now(real);
        for (const f of this.flights.landed(t))
            this.onLand(f);
        this._settled();
        t = this.clock.now(real);
        // 끝난 눌림은 시간으로 지운다. 그릴 때 지우면 바로 다른 카드에 덮인 것이 남아 화면을 끝없이 다시 그린다.
        for (const [key, b] of this.bounces)
            if (t - b.t0 >= BOUNCE_MS)
                this.bounces.delete(key);
        ctx.clearRect(0, 0, L.W, L.H);
        this._drawBoard(game, drag, kbState, t);
        for (const f of this.flights.all())
            this._drawFlight(f, t);
        this._drawImpacts(t);
        if (drag.isDragging)
            this._drawDragCards(drag);
        if (kbState.ctrlHeld)
            this._drawKeyOverlay(game);
        // 끝의 연출은 실제로 흐른 시간만큼 진행한다: 화면 갱신이 느려도 슬로모션이 되지 않는다.
        // 탭이 가려졌다 돌아온 것처럼 간격이 아주 길면 한 번에 MAX_FRAME_DT 까지만.
        if (this._winAnimActive || this._failAnimating) {
            const dt = this._lastFrameTime > 0 ? Math.min((real - this._lastFrameTime) / 1000, MAX_FRAME_DT) : 1 / 60;
            this._lastFrameTime = real;
            if (this._winAnimActive)
                this._stepWinAnim(dt);
            if (this._failAnimating)
                this._stepFailAnim(dt);
        }
        return this.isAnimating || this.bounces.size > 0 || this.marks.length > 0 || this.sparks.length > 0;
    }
    _drawBoard(game, drag, kbState, t) {
        const held = new Set(drag.isDragging ? drag.cards : []);
        // 포기한 판은 연출이 끝난 뒤에도 카드가 되살아나 보이지 않게 계속 비워 둔다.
        const gone = this._failAnimating || game.state === 'lost';
        const resting = (c) => !held.has(c) && !this.flights.has(c);
        for (let d = 0; d < TOTAL_DECKS; d++) {
            const o = this._origin(d), cards = game.getDeck(d).toArray();
            this._drawSlot(o.x, o.y, isFoundation(d) ? 'cdhs'[d] : isTableau(d) ? '' : 'free');
            if (gone || (this._winAnimActive && isFoundation(d)))
                continue;
            if (isTableau(d)) {
                const ys = columnYs(cards.length, this.layout);
                cards.forEach((card, i) => { if (resting(card))
                    this._drawCard(card, o.x, ys[i], t); });
            }
            else {
                // 쌓인 것 가운데 놓여 있는 맨 위 한 장만 그린다.
                for (let k = cards.length - 1; k >= 0; k--)
                    if (resting(cards[k])) {
                        this._drawCard(cards[k], o.x, o.y, t);
                        break;
                    }
            }
        }
        if (gone)
            return;
        // 고른 덱과, 지금 놓으면 받아 줄 덱
        if (kbState.selectedDeck !== null)
            this._drawSelectHighlight(this._deckBox(kbState.selectedDeck, game));
        if (drag.isDragging && drag.target !== null)
            this._drawSelectHighlight(this._deckBox(drag.target, game));
    }
    /** 덱에서 강조할 자리: 줄은 전체, 나머지는 한 칸. */
    _deckBox(di, game) {
        const o = this._origin(di);
        return { ...o, w: this.layout.cardW, h: this.getDeckBottomY(di, game) - o.y };
    }
    _drawDragCards(drag) {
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
    _drawCard(card, x, y, t = -1) {
        const b = t >= 0 ? this.bounces.get(cardKey(card)) : undefined; // 끝난 것은 render() 가 미리 지웠다
        if (!b) {
            this.art.draw(this.ctx, card.imageName, x, y);
            return;
        }
        this._drawScaled(card.imageName, x, y, 1 - squash((t - b.t0) / BOUNCE_MS, b.amp));
    }
    _drawScaled(name, x, y, k) {
        const { ctx } = this, { cardW, cardH } = this.layout;
        ctx.save();
        ctx.translate(x + cardW / 2, y + cardH / 2);
        ctx.scale(k, k);
        this.art.draw(ctx, name, -cardW / 2, -cardH / 2);
        ctx.restore();
    }
    _drawFlight(f, t) {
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
    _drawImpacts(t) {
        if (!this.marks.length && !this.sparks.length)
            return;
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
    _glowSprite() {
        if (this.glow)
            return this.glow;
        const c = document.createElement('canvas');
        c.width = c.height = 128;
        const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 8, 64, 64, 64);
        r.addColorStop(0, 'rgba(255,240,190,1)');
        r.addColorStop(0.35, 'rgba(255,220,130,0.55)');
        r.addColorStop(1, 'rgba(255,200,90,0)');
        g.fillStyle = r;
        g.fillRect(0, 0, 128, 128);
        return this.glow = c;
    }
    /** 빈 자리. mark: 무늬 글자(c d h s), 'free'(프리셀), ''(줄) */
    _drawSlot(x, y, mark) {
        const { ctx } = this, { cardW: w, cardH: h } = this.layout;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x + 1, y + 1, w - 2, h - 2, w * 0.075);
        ctx.fillStyle = 'rgba(0,0,0,0.26)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.32)';
        ctx.lineWidth = 1.5;
        if (mark === 'free')
            ctx.setLineDash([w * 0.09, w * 0.06]); // 잠깐 두는 자리는 점선
        ctx.stroke();
        if (mark && mark !== 'free') {
            ctx.translate(x + w / 2, y + h / 2);
            ctx.fillStyle = 'rgba(255,255,255,0.42)';
            drawSuit(ctx, mark, w * 0.5);
        }
        ctx.restore();
    }
    _drawSelectHighlight(b) {
        const { ctx } = this;
        ctx.save();
        ctx.strokeStyle = this.accent;
        ctx.beginPath();
        ctx.roundRect(b.x - 3, b.y - 3, b.w + 6, b.h + 6, b.w * 0.09);
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
    }
    // ─── Ctrl 키 오버레이 ──────────────────────────────────────────────────
    /** Ctrl 을 누르는 동안 덱마다 글쇠를 보인다. */
    _drawKeyOverlay(game) {
        const { ctx } = this, L = this.layout;
        const size = Math.max(18, Math.floor(L.cardW * 0.32)), font = Math.max(12, Math.floor(size * 0.6));
        const pill = (text, cx, cy, w, h, px) => {
            ctx.beginPath();
            ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 7);
            ctx.fillStyle = 'rgba(14,16,26,0.88)';
            ctx.fill();
            ctx.strokeStyle = this.accent;
            ctx.lineWidth = 2;
            ctx.stroke();
            ctx.fillStyle = this.accent;
            ctx.font = `700 ${px}px system-ui, sans-serif`;
            ctx.fillText(text, cx, cy + px * 0.05);
        };
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.fillRect(0, 0, L.W, L.H);
        for (let d = 0; d < TOTAL_DECKS; d++) {
            const b = this._deckBox(d, game);
            pill(DECK_KEYS[d], b.x + b.w / 2, b.y + b.h / 2, Math.min(L.cardW, size * 1.8), size * 1.4, font);
        }
        // 아래의 풀이. 좁으면 두 줄로 나눈다.
        const all = ['QWER 올리는 칸', 'UIOP 프리셀', '1~8 줄', 'Enter 올리기'], px = 13;
        const rows = L.W < 480 ? [all.slice(0, 2), all.slice(2)] : [all];
        ctx.font = `700 ${px}px system-ui, sans-serif`;
        rows.map(r => r.join('   ')).forEach((text, i) => pill(text, L.W / 2, L.H - 18 - (rows.length - 1 - i) * 30, ctx.measureText(text).width + 24, 26, px));
        ctx.restore();
    }
    // ── 승리 이펙트 ──────────────────────────────────────────────────────────
    /** onComplete 는 마지막 카드가 사라진 뒤에 한 번 불린다. */
    startWinEffect(game, onComplete = () => { }) {
        if (!this.fx) {
            onComplete();
            return;
        }
        this._effectDone = onComplete;
        this._lastFrameTime = 0;
        this._winAnimCards = [];
        this._winSparks = [];
        const { cardW, cardH } = this.layout;
        // 파운데이션 맨 위 카드부터 네 덱을 번갈아 순차 발사 (클래식 캐스케이드)
        let order = 0;
        for (let layer = 0; layer < 13; layer++) {
            for (let di = DeckIndex.Found1; di <= DeckIndex.Found4; di++) {
                const deck = game.getDeck(di);
                const ci = deck.size() - 1 - layer;
                if (ci < 0)
                    continue;
                const rect = this.getCardRect(di, ci, game);
                const dir = Math.random() < 0.5 ? -1 : 1;
                this._winAnimCards.push({
                    card: deck.get(ci),
                    x: rect.x, y: rect.y,
                    vx: dir * (2.5 + Math.random() * 4.5),
                    vy: -(4 + Math.random() * 6),
                    angle: 0,
                    vAngle: dir * (0.04 + Math.random() * 0.1),
                    alpha: 1,
                    delay: order * 0.09,
                    elapsed: 0,
                    w: cardW, h: cardH,
                    bounces: 0,
                    done: false,
                    trail: [],
                });
                order++;
            }
        }
        this._winAnimActive = true;
    }
    /** 연출이 끝났다: 기다리던 일을 한 번 한다. */
    _endEffect() {
        this._lastFrameTime = 0;
        const done = this._effectDone;
        this._effectDone = null;
        done?.();
    }
    /** 승리 이펙트를 dt 초만큼 진행하고 그린다 */
    _stepWinAnim(dt) {
        const { count, step } = simSteps(dt);
        for (let i = 0; i < count; i++)
            this._updateWinAnim(step);
        this._drawWinAnim();
        const allDone = this._winAnimCards.every(c => c.done) && this._winSparks.length === 0;
        if (allDone) {
            this._winAnimActive = false;
            this._endEffect();
        }
    }
    /** 승리 이펙트 물리 계산 한 단계 (그리지 않음) */
    _updateWinAnim(dt) {
        const f = dt * 60; // 물리 계수는 60fps 기준으로 튜닝되어 있다
        const W = this.canvas.clientWidth;
        const H = this.canvas.clientHeight;
        const G = 0.45; // 중력
        for (const c of this._winAnimCards) {
            c.elapsed += dt;
            if (c.done || c.elapsed < c.delay)
                continue;
            c.vy += G * f;
            c.x += c.vx * f;
            c.y += c.vy * f;
            c.angle += c.vAngle * f;
            // 바닥 바운스 — 튕길 때마다 힘이 줄고 스파크가 튐
            if (c.y + c.h > H && c.vy > 0) {
                c.y = H - c.h;
                c.vy = -c.vy * (0.6 + Math.random() * 0.15);
                c.vAngle *= 0.8;
                c.bounces++;
                this._emitSparks(c.x + c.w / 2, H - 4, 6 + Math.floor(Math.random() * 5), -Math.abs(c.vy));
                // 더 못 튀면 수평으로 가속해 화면 밖으로 굴러가게
                if (c.bounces >= 4 || Math.abs(c.vy) < 3)
                    c.vx *= 1.2;
            }
            // 화면 밖으로 나가면 종료
            if (c.x > W + c.w || c.x < -c.w * 2 || c.y > H + c.h * 2) {
                c.done = true;
                c.alpha = 0;
                continue;
            }
            // 잔상 기록
            c.trail.push({ x: c.x, y: c.y, angle: c.angle });
            if (c.trail.length > 9)
                c.trail.shift();
            // 비행 중 금빛 반짝이
            if (Math.random() < 0.25 * f) {
                this._emitSparks(c.x + Math.random() * c.w, c.y + Math.random() * c.h, 1, 0);
            }
        }
        for (const s of this._winSparks) {
            s.vy += 0.12 * f;
            s.x += s.vx * f;
            s.y += s.vy * f;
            s.life -= s.decay * f;
        }
        this._winSparks = this._winSparks.filter(s => s.life > 0);
    }
    _drawWinAnim() {
        const { ctx } = this;
        // 1) 아직 발사 전인 카드는 제자리에 표시 — 배열 역순 = 아래 카드부터 그려서 z순서 유지
        for (let i = this._winAnimCards.length - 1; i >= 0; i--) {
            const c = this._winAnimCards[i];
            if (c.elapsed < c.delay && !c.done) {
                this._drawCard(c.card, c.x, c.y);
            }
        }
        // 2) 발사된 카드: 잔상 → 본체 순으로 그림
        for (const c of this._winAnimCards) {
            if (c.done || c.elapsed < c.delay)
                continue;
            for (let i = 0; i < c.trail.length - 1; i += 2) {
                const t = c.trail[i];
                ctx.save();
                ctx.globalAlpha = 0.25 * ((i + 1) / c.trail.length);
                ctx.translate(t.x + c.w / 2, t.y + c.h / 2);
                ctx.rotate(t.angle);
                this._drawCard(c.card, -c.w / 2, -c.h / 2);
                ctx.restore();
            }
            ctx.save();
            ctx.translate(c.x + c.w / 2, c.y + c.h / 2);
            ctx.rotate(c.angle);
            this._drawCard(c.card, -c.w / 2, -c.h / 2);
            ctx.restore();
        }
        // 3) 스파크
        ctx.save();
        ctx.globalCompositeOperation = 'lighter'; // 겹칠수록 밝아지는 글로우
        for (const s of this._winSparks) {
            ctx.globalAlpha = s.life;
            ctx.fillStyle = `hsl(${s.hue}, 100%, ${55 + s.life * 30}%)`;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size * s.life, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
    /** 금빛 스파크 파티클 방출 */
    _emitSparks(x, y, count, baseVy) {
        if (this._winSparks.length > 400)
            return; // 파티클 수 상한
        for (let i = 0; i < count; i++) {
            this._winSparks.push({
                x, y,
                vx: (Math.random() - 0.5) * 5,
                vy: baseVy * 0.3 - Math.random() * 2,
                life: 1,
                decay: 0.02 + Math.random() * 0.03,
                size: 1.5 + Math.random() * 2.5,
                hue: 40 + Math.random() * 20, // 금색 계열
            });
        }
    }
    // ── 패배 이펙트 (바람에 흩날리기) ────────────────────────────────────────
    /** 포기와 다시 하기. onComplete 는 카드가 모두 사라진 뒤에 한 번 불린다. */
    startFailEffect(game, onComplete = () => { }) {
        if (!this.fx) {
            onComplete();
            return;
        }
        this._effectDone = onComplete;
        this._lastFrameTime = 0;
        this._failAnimCards = [];
        this._failAnimating = true;
        const { cardW, cardH } = this.layout;
        // 테이블 위의 모든 카드가 대상 — Tableau 뿐 아니라 FreeCell·Foundation 카드도 함께 날아간다.
        // (이펙트 중에는 보드를 그리지 않으므로, 여기서 빠진 카드는 그냥 사라져 보인다)
        // 각 덱은 아래 → 위 순서로 넣어, 대기 중인 카드를 배열 순서대로 그리면 쌓인 모양이 유지된다.
        const decks = [];
        for (let di = DeckIndex.Tableau1; di <= DeckIndex.Tableau8; di++)
            decks.push(di);
        for (let di = DeckIndex.Free1; di <= DeckIndex.Free4; di++)
            decks.push(di);
        for (let di = DeckIndex.Found1; di <= DeckIndex.Found4; di++)
            decks.push(di);
        for (const di of decks) {
            const deck = game.getDeck(di);
            for (let ci = 0; ci < deck.size(); ci++) {
                const rect = this.getCardRect(di, ci, game);
                this._failAnimCards.push({
                    card: deck.get(ci),
                    x: rect.x, y: rect.y,
                    vx: (Math.random() - 0.3) * 6 + 2, // 주로 오른쪽으로
                    vy: (Math.random() - 0.5) * 4,
                    angle: 0,
                    vAngle: (Math.random() - 0.5) * 0.15,
                    alpha: 1,
                    delay: Math.random() * 1.5,
                    elapsed: 0,
                    w: cardW, h: cardH,
                    firePhase: Math.random() * Math.PI * 2,
                });
            }
        }
    }
    /** 패배 이펙트를 dt 초만큼 진행하고 그린다 */
    _stepFailAnim(dt) {
        const { count, step } = simSteps(dt);
        for (let i = 0; i < count; i++)
            this._updateFailAnim(step);
        this._drawFailAnim();
        const allDone = this._failAnimCards.every(c => c.alpha <= 0);
        if (allDone) {
            this._failAnimating = false;
            this._failAnimCards = [];
            this._endEffect();
        }
    }
    /** 패배 이펙트 물리 계산 한 단계 (그리지 않음) */
    _updateFailAnim(dt) {
        const f = dt * 60; // 물리 계수는 60fps 기준으로 튜닝되어 있다
        const W = this.canvas.clientWidth;
        const H = this.canvas.clientHeight;
        for (const c of this._failAnimCards) {
            c.elapsed += dt;
            if (c.elapsed < c.delay || c.alpha <= 0)
                continue;
            c.vx *= Math.pow(0.99, f);
            c.vy += 0.15 * f; // 약한 중력
            c.x += c.vx * f;
            c.y += c.vy * f;
            c.angle += c.vAngle * f;
            c.firePhase += 0.1 * f;
            if (c.x > W + 100 || c.x < -100 || c.y > H + 100) {
                c.alpha = 0;
                continue;
            }
            c.alpha = Math.max(0, c.alpha - 0.008 * f);
        }
    }
    _drawFailAnim() {
        const { ctx } = this;
        // 1) 아직 날아가지 않은 카드는 제자리에 표시 (시작하자마자 전부 사라졌다가 하나씩 나타나는 것 방지)
        for (const c of this._failAnimCards) {
            if (c.elapsed < c.delay)
                this._drawCard(c.card, c.x, c.y);
        }
        // 2) 날아가는 카드: 대기 중인 카드 위에 그림
        for (const c of this._failAnimCards) {
            if (c.elapsed < c.delay || c.alpha <= 0)
                continue;
            ctx.save();
            ctx.globalAlpha = c.alpha;
            ctx.translate(c.x + c.w / 2, c.y + c.h / 2);
            ctx.rotate(c.angle);
            // 불타는 흔들림 효과
            const wobble = Math.sin(c.firePhase) * 2;
            this._drawCard(c.card, -c.w / 2 + wobble, -c.h / 2);
            // 불꽃 파티클 (맨 위에)
            if (c.alpha > 0.3) {
                this._drawFire(0, -c.h / 2, c.w);
            }
            ctx.restore();
        }
    }
    _drawFire(cx, cy, w) {
        const { ctx } = this;
        const fireColors = ['#ff6f00', '#ff8f00', '#ffca28', '#fff176'];
        const count = 5;
        for (let i = 0; i < count; i++) {
            const px = cx + (Math.random() - 0.5) * w;
            const py = cy - Math.random() * 15;
            const r = Math.random() * 4 + 2;
            const col = fireColors[Math.floor(Math.random() * fireColors.length)];
            ctx.beginPath();
            ctx.arc(px, py, r, 0, Math.PI * 2);
            ctx.fillStyle = col;
            ctx.fill();
        }
    }
    get isAnimating() { return this._winAnimActive || this._failAnimating || this.flights.size > 0; }
    get isFailAnimating() { return this._failAnimating; }
}
/** 무늬 하나를 (0, 0) 에 채운다. 글꼴의 ♠♥♦♣ 는 기기마다 크기와 색이 달라 도형으로 그린다. */
export function drawSuit(ctx, suit, size) {
    ctx.save();
    ctx.scale(size / 100, size / 100);
    ctx.fill(new Path2D(SUIT_PATHS[suit]));
    ctx.restore();
}
/** 가운데가 (0, 0) 이고 한 변이 100 인 무늬의 길. index.html 의 아이콘과 같은 꼴이다. */
export const SUIT_PATHS = {
    h: 'M0 46C-22 24-48 6-48-18C-48-36-36-46-23-46C-12-46-4-40 0-30C4-40 12-46 23-46C36-46 48-36 48-18C48 6 22 24 0 46Z',
    d: 'M0-50C10-30 22-14 38 0C22 14 10 30 0 50C-10 30-22 14-38 0C-22-14-10-30 0-50Z',
    s: 'M0-50C18-26 46-10 46 14C46 28 36 36 25 36C16 36 9 32 5 26C6 36 9 44 16 50H-16C-9 44-6 36-5 26C-9 32-16 36-25 36C-36 36-46 28-46 14C-46-10-18-26 0-50Z',
    c: 'M0-50A22 22 0 0 1 17-14A22 22 0 1 1 5 20C6 34 9 44 16 50H-16C-9 44-6 34-5 20A22 22 0 1 1-17-14A22 22 0 0 1 0-50Z',
};
//# sourceMappingURL=renderer.js.map