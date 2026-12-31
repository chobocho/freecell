/**
 * settings.ts - 설정 값과 저장(localStorage). 판(IndexedDB)과 따로 두어 옛 저장본은 그대로 이어진다.
 */
import { BACKGROUNDS, FRONTS } from './theme.js';
export const SETTINGS_KEY = 'freecell.settings';
/** 처음 켰을 때의 값. 여덟 줄이라 카드가 작으므로 숫자가 큰 앞면으로 시작한다. */
export function defaultSettings(reducedMotion = false) {
    return { bg: 'felt', front: 'big', sfx: true, music: false, vibrate: true, fx: !reducedMotion, logo: true };
}
/** 저장된 글자를 읽는다. 모르는 값이나 깨진 값은 그 항목만 기본값으로 돌린다. */
export function parseSettings(text, base) {
    let raw = {};
    try {
        const v = text ? JSON.parse(text) : null;
        if (v && typeof v === 'object')
            raw = v;
    }
    catch { /* 깨진 저장은 버린다 */ }
    const pick = (key, list) => list.some(x => x.id === raw[key]) ? raw[key] : base[key];
    const flag = (key) => typeof raw[key] === 'boolean' ? raw[key] : base[key];
    return {
        bg: pick('bg', BACKGROUNDS), front: pick('front', FRONTS),
        sfx: flag('sfx'), music: flag('music'), vibrate: flag('vibrate'), fx: flag('fx'), logo: flag('logo'),
    };
}
export function loadSettings() {
    const base = defaultSettings(matchMedia('(prefers-reduced-motion: reduce)').matches);
    try {
        return parseSettings(localStorage.getItem(SETTINGS_KEY), base);
    }
    catch {
        return base;
    }
}
export function saveSettings(s) {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
    }
    catch { /* 저장할 수 없는 창이면 이번에만 쓴다 */ }
}
//# sourceMappingURL=settings.js.map