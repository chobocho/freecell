/**
 * 가짜 DOM: main.ts 와 ui.ts 가 쓰는 만큼만 흉내 낸다 (배치와 그림은 없다. 그것은 tests/e2e 가 진짜 브라우저로 본다).
 * 고르개(selector)는 '태그', '.클래스', '[속성]', '#아이디' 의 이음과 자손(공백)만 안다.
 */
const noop = () => {};
const ctx = new Proxy({ canvas: {} }, {
  get: (o, k) => (k in o ? o[k] : k === 'measureText' ? () => ({ width: 0 }) : k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : /Gradient$/.test(k) ? () => ({ addColorStop: noop }) : noop),
  set: (o, k, v) => { o[k] = v; return true; },
});
const camel = k => k.replace(/-(\w)/g, (_, c) => c.toUpperCase());

export class El {
  constructor(tag, id = '') {
    this.tag = tag; this.id = id; this.kids = []; this.parent = null; this.attrs = {}; this.dataset = {}; this.on = {};
    this.style = { setProperty: noop }; this.hidden = false; this.disabled = false; this.value = ''; this.own = '';
    this.clientWidth = 800; this.clientHeight = 600; this.scrollHeight = 0; this.isConnected = true; this.offsetParent = this;
    const set = this.cls = new Set();
    this.classList = {
      add: c => set.add(c), remove: c => set.delete(c), contains: c => set.has(c),
      toggle: (c, on) => { (on ?? !set.has(c)) ? set.add(c) : set.delete(c); },
    };
  }
  set className(v) { this.cls.clear(); for (const c of v.split(' ')) if (c) this.cls.add(c); }
  get textContent() { return this.own + this.kids.map(k => (typeof k === 'string' ? k : k.textContent)).join(''); }
  set textContent(v) { this.own = String(v); this.kids = []; }
  get childElementCount() { return this.kids.filter(k => k instanceof El).length; }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k.startsWith('data-')) this.dataset[camel(k.slice(5))] = String(v);
    if (k === 'hidden') this.hidden = true;
  }
  append(...list) { for (const k of list) { if (k instanceof El) k.parent = this; this.kids.push(k); } }
  replaceChildren(...list) { this.own = ''; this.kids = []; this.append(...list); }
  replaceWith(el) { el.isConnected = true; }
  matches(sel) {
    return (sel.match(/[#.]?[\w-]+|\[[^\]]+\]/g) ?? []).every(p => (p[0] === '.' ? this.cls.has(p.slice(1))
      : p[0] === '#' ? this.id === p.slice(1) : p[0] === '[' ? p.slice(1, -1) in this.attrs : this.tag === p));
  }
  closest(sel) { for (let e = this; e; e = e.parent) if (e.matches(sel)) return e; return null; }
  querySelectorAll(sel) {
    const parts = sel.replace(/:not\([^)]*\)/g, '').trim().split(/\s+/), out = [];
    const walk = (el, i) => {
      for (const k of el.kids) if (k instanceof El) {
        const hit = k.matches(parts[i]);
        if (hit && i === parts.length - 1) out.push(k);
        walk(k, hit && i < parts.length - 1 ? i + 1 : i);
      }
    };
    walk(this, 0);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  addEventListener(type, fn) { (this.on[type] ??= []).push(fn); }
  fire(type, ev = {}) { for (const fn of this.on[type] ?? []) fn({ preventDefault: noop, target: this, currentTarget: this, ...ev }); }
  click() { if (!this.disabled) this.fire('click'); }
  focus() {} blur() {} select() {}
  animate() { return { cancel: noop }; }
  getContext() { return ctx; }
  getBoundingClientRect() { return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight }; }
}
export class Input extends El {}

const byId = new Map();
/** id 로 찾는다. 처음 찾는 것은 그때 만든다. */
export function el(id) {
  if (!byId.has(id)) byId.set(id, new El('div', id));
  return byId.get(id);
}

/** 창(window)과 문서(document)에 걸린 듣는 이들 */
export const heard = {};
const listen = (type, fn) => { (heard[type] ??= []).push(fn); };

/** 전역에 심는다. 시작할 때 숨어 있는 것과 안에 자식이 있어야 하는 것은 index.html 과 같게 맞춘다. */
export function install() {
  el('modal').classList.add('hidden');
  el('modal').append(el('panel'));
  el('toast').append(new El('img'), new El('p'));
  const levels = new El('div');
  Object.assign(globalThis, {
    HTMLElement: El, HTMLInputElement: Input, HTMLTextAreaElement: class {}, KeyboardEvent: class {},
    ResizeObserver: class { observe() {} },
    Image: class { set src(_v) { queueMicrotask(() => this.onerror?.()); } },
    localStorage: { getItem: () => null, setItem: noop },
    matchMedia: () => ({ matches: false }),
    location: { href: 'file:///' }, history: { state: null, pushState: noop, replaceState: noop, go: noop },
    document: {
      // 시작 로고는 끈 화면으로 친다
      getElementById: id => (id === 'splash' ? null : el(id)), addEventListener: listen, visibilityState: 'visible', hidden: false, activeElement: null,
      createElement: tag => new (tag === 'input' ? Input : El)(tag), createElementNS: (_ns, tag) => new El(tag),
      querySelector: sel => (sel.includes('[data-levels]') ? levels : null), querySelectorAll: () => [],
      documentElement: new El('html'),
    },
  });
  globalThis.window = {
    devicePixelRatio: 1, innerWidth: 800, innerHeight: 600,
    addEventListener: listen,
    setTimeout: globalThis.setTimeout, setInterval: globalThis.setInterval,
  };
}
