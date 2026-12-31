import { SLAM_MS, GLIDE_MS, FLIP_MS, slamPos, slamLift, glidePos } from './feel.js';
export const cardKey = (c) => c.figure * 16 + c.number;
/** 시각 t 의 모습. turn 은 뒤집히는 동안의 가로 배율(1 이면 정면)이다. */
export function poseOf(f, t) {
    const p = Math.min(1, Math.max(0, (t - f.t0) / f.ms));
    const e = f.style === 'slam' ? slamPos(p) : glidePos(p);
    const lift = f.style === 'slam' ? slamLift(p) : Math.sin(Math.PI * p) * (f.style === 'glide' ? 0.25 : 0.45);
    const turning = f.open0 !== f.open1;
    return {
        x: f.x0 + (f.x1 - f.x0) * e,
        y: f.y0 + (f.y1 - f.y0) * e,
        lift: Math.max(0, lift),
        open: turning ? (p < 0.5 ? f.open0 : f.open1) : f.open1,
        turn: turning ? Math.max(0.04, Math.abs(Math.cos(Math.PI * p))) : 1,
    };
}
const MS = { slam: SLAM_MS, glide: GLIDE_MS, flip: FLIP_MS, deal: 260 };
export class Flights {
    constructor() {
        this.list = [];
        this.byKey = new Map();
    }
    get size() { return this.list.length; }
    has(card) { return this.byKey.has(cardKey(card)); }
    all() { return this.list; }
    clear() { this.list = []; this.byKey.clear(); }
    /** 날고 있는 카드의 지금 자리로 spots 를 고친다: 도중에 다시 옮기면 거기서부터 난다. */
    current(spots, t) {
        for (const f of this.list) {
            const s = spots.get(f.key);
            if (!s)
                continue;
            const p = poseOf(f, t);
            s.x = p.x;
            s.y = p.y;
            s.open = p.open;
        }
    }
    /**
     * 앞뒤의 자리를 견줘 날린다. 덱이 바뀐 카드는 opts 대로, 같은 덱에서 밀리거나 뒤집힌 카드는 조용히 움직인다.
     * @returns 덱이 바뀐 카드의 수. O(카드 수)
     */
    launch(before, after, t, opts) {
        const moved = [];
        for (const [key, b] of after) {
            const a = before.get(key);
            if (!a)
                continue;
            // 이미 그 자리로 날고 있으면 그대로 둔다: 새로 띄우면 세기와 남은 시간을 잃는다.
            const old = this.byKey.get(key);
            if (old && old.x1 === b.x && old.y1 === b.y && old.open1 === b.open)
                continue;
            const far = Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 1.5;
            if (!far && a.open === b.open) {
                this.drop(key);
                continue;
            }
            const main = a.deck !== b.deck || (far && opts.style === 'glide');
            const f = {
                key, card: b.card, x0: a.x, y0: a.y, x1: b.x, y1: b.y, open0: a.open, open1: b.open, deck: b.deck,
                style: main ? opts.style : a.open !== b.open ? 'flip' : 'glide',
                t0: t + (main ? opts.delay ?? 0 : a.open !== b.open ? 60 : 0),
                ms: 0, strength: main ? opts.strength ?? 0 : 0, last: false,
            };
            f.ms = MS[f.style];
            this.drop(key);
            this.list.push(f);
            this.byKey.set(key, f);
            if (main && a.deck !== b.deck)
                moved.push(f);
        }
        moved.forEach((f, i) => { f.t0 += i * (opts.gap ?? 0); f.last = i === moved.length - 1; });
        return moved.length;
    }
    drop(key) {
        const old = this.byKey.get(key);
        if (!old)
            return;
        this.byKey.delete(key);
        this.list.splice(this.list.indexOf(old), 1);
    }
    /** 닿은 것을 꺼낸다(먼저 닿은 순서). */
    landed(t) {
        if (!this.list.some(f => t >= f.t0 + f.ms))
            return [];
        const done = this.list.filter(f => t >= f.t0 + f.ms).sort((a, b) => (a.t0 + a.ms) - (b.t0 + b.ms));
        this.list = this.list.filter(f => t < f.t0 + f.ms);
        for (const f of done)
            this.byKey.delete(f.key);
        return done;
    }
}
//# sourceMappingURL=flights.js.map