export const SLAM_MS = 230;
export const GLIDE_MS = 190;
export const FLIP_MS = 210;
export const BOUNCE_MS = 300;
/** 내리치기: 늦게 떨어지고 끝에서 가장 빠르다. t: 0…1 */
export const slamPos = (t) => Math.pow(t, 2.3);
/** 내리치기의 높이: 먼저 들렸다가 꽂힌다. */
export const slamLift = (t) => Math.sin(Math.PI * Math.pow(t, 0.55)) * 0.9;
/** 미끄러지기: 제자리로 돌아갈 때. */
export const glidePos = (t) => 1 - Math.pow(1 - t, 3);
/** 닿은 뒤의 눌림(배율에서 뺄 값). 감쇠 진동이고 t=1 에서 0 이다. */
export const squash = (t, amp) => amp * Math.cos(t * Math.PI * 3) * Math.pow(1 - t, 2);
export const squashAmp = (s) => 0.10 + 0.05 * s;
export const freezeMs = (s) => s > 0 ? 30 + 28 * s : 0;
export const shakeAmp = (s) => 1.2 + 2.2 * s;
export const shakeMs = (s) => 130 + 50 * s;
export const markScale = (s) => 2.3 + 0.7 * s;
export const markMs = (s) => 260 + 40 * s;
export const sparkCount = (s) => s > 0 ? 5 + 5 * s : 0;
export const buzzMs = (s) => [6, 14, 26][s];
/**
 * 연출의 시계. hitStop 은 시계를 잠깐 멈춘다: 날던 것이 모두 그 자리에 매달려 있다가 이어진다.
 * 흔들림은 진짜 시간으로 돌아서, 멈춘 카드가 떠는 그 순간이 "맞았다"는 느낌을 만든다.
 */
export class FxClock {
    constructor() {
        /** 지금까지 멈춰 있던 시간의 합 */
        this.lost = 0;
        /** 이때(진짜 시간)까지 멈춘다 */
        this.until = 0;
        /** 멈춘 동안 보여 줄 시각 */
        this.held = 0;
    }
    now(real) { return real < this.until ? this.held : real - this.lost; }
    hitStop(ms, real) {
        if (ms <= 0)
            return;
        if (real < this.until) { // 이미 멈춰 있으면 더 늦게 끝나는 쪽만 남긴다
            const end = Math.max(this.until, real + ms);
            this.lost += end - this.until;
            this.until = end;
            return;
        }
        this.held = real - this.lost;
        this.until = real + ms;
        this.lost += ms;
    }
}
//# sourceMappingURL=feel.js.map