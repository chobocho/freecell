/**
 * ui.ts - 판 밖의 화면: 창(묻기, 일시정지, 결과, 설정, 도움말), 짧은 알림, 도장.
 *
 * 창은 #modal 하나를 돌려 쓰므로 둘이 겹쳐 뜨지 않는다. 묻는 창과 도움말, 알림은 지희와 보희의
 * 말풍선이고, 정보가 많은 설정은 보통 창이다. 게임의 규칙은 모르고, 할 일은 콜백으로 받는다.
 */
import { assetUrl } from './assets.js';
import { DIFFICULTIES, DIFFICULTY_LABEL } from './difficulty.js';
import { parseGameNumber } from './gamenumber.js';
import { HELP, isJihee, type Block, type Example, type Face, type Run } from './help.js';
import { MAX_GAME_NUMBER } from './lfsr.js';
import type { Settings } from './settings.js';
import { formatTime, total, winRate, type LevelStats, type Stats } from './stats.js';
import { BACKGROUNDS, FRONTS, backgroundOf, bgImage, frontCell, frontOf, type Front } from './theme.js';

export const VERSION = '2.3.0';

type Child = Node | string | null | false;
/** 작은 요소 하나. on 으로 시작하는 것은 이벤트, class 는 className. */
export function h(tag: string, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c) el.append(c);
  return el;
}

export function icon(name: string): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), use = document.createElementNS(ns, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

const faceUrl = (f: Face): string => assetUrl(`asset/img/talk_${f}.webp`);
const portrait = (f: Face): HTMLElement => h('img', { src: faceUrl(f), alt: '' });

/** 카드 한 장: 시트의 한 칸을 배경으로 오린다. */
export function cardPic(front: Front, name: string): HTMLElement {
  const el = h('span', { class: 'pic' }), c = frontCell(front, name);
  el.style.backgroundImage = `url("${assetUrl(front.sheet)}")`;
  el.style.backgroundSize = `${c.cols * 100}% ${c.rows * 100}%`;
  el.style.backgroundPosition = `${c.cols > 1 ? c.col / (c.cols - 1) * 100 : 0}% ${c.rows > 1 ? c.row / (c.rows - 1) * 100 : 0}%`;
  return el;
}

/** 말풍선 한 마디 */
function talk(face: Face, text: string): HTMLElement {
  return h('div', { class: `talk ${isJihee(face) ? 'jihee' : 'bohee'}` }, portrait(face), h('p', {}, text));
}

/** 게임 번호를 적는 칸. read 는 적힌 것을 읽고, 잘못이면 칸 밑에 알린 다음 null 을 준다. */
export interface NumberField { el: HTMLElement; read: () => number | 'blank' | null }

export interface ResultInfo {
  won: boolean; game: string; moves: number; time: string;
  next: () => void; pick: () => void; exit: () => void;
  /** 처음 배열을 모르는 옛 판이면 null */
  again: (() => void) | null;
}

export interface AskButton { label: string; kind: 'go' | 'stop' | 'plain'; run: () => void }

export class Ui {
  private modal = document.getElementById('modal')!;
  private panel = document.getElementById('panel')!;
  private toastEl = document.getElementById('toast')!;
  private stampEl = document.getElementById('stamp') as HTMLImageElement;
  private toastTimer = 0;
  /** Esc 와 뒤로 단추가 할 일. 없으면 닫을 수 없는 창이다. */
  private back: (() => void) | null = null;
  private returnTo: Element | null = null;
  private stampAnim: Animation | null = null;

  constructor(private readonly click: () => void) {
    // 창 밖(어두운 곳)을 누르면 한 단계 물러난다. 창 안에서 글쇠로 초점을 옮긴다.
    this.modal.addEventListener('pointerdown', e => { if (e.target === this.modal) this.escape(); });
    window.addEventListener('keydown', e => this.moveFocus(e));
  }

  /** 뒤로 물러날 곳이 있는 창인가. 결과 창은 없다. */
  get canGoBack(): boolean { return this.back !== null; }
  get isOpen(): boolean { return !this.modal.classList.contains('hidden'); }

  close(): void {
    if (!this.isOpen) return;
    this.modal.classList.add('hidden');
    this.panel.replaceChildren();
    this.back = null;
    if (this.returnTo instanceof HTMLElement && this.returnTo.isConnected) this.returnTo.blur();
    this.returnTo = null;
  }

  /** 한 단계 물러난다. 처리했으면 true. */
  escape(): boolean {
    if (!this.isOpen) return false;
    this.back?.();
    return true;
  }

  private show(content: HTMLElement, back: (() => void) | null, width = 440): void {
    if (!this.isOpen) this.returnTo = document.activeElement;
    this.panel.style.setProperty('--w', `${width}px`);
    this.panel.replaceChildren(content);
    this.back = back;
    this.modal.classList.remove('hidden');
    (content.querySelector<HTMLElement>('[data-first]') ?? content.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
  }

  /** 방향 글쇠: 단추 사이를 옮긴다. 도움말에서 ←→ 는 쪽을 넘긴다. 숫자는 게임 번호 칸으로 간다. */
  private moveFocus(e: KeyboardEvent): void {
    const root = this.isOpen ? this.panel : document.getElementById('start-overlay')!;
    if (root.closest('.hidden') || e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = e.target instanceof HTMLInputElement;
    const field = root.querySelector<HTMLInputElement>('.number input');
    if (field && !typing) {
      if (/^\d$/.test(e.key)) { field.focus(); return; }          // 누른 숫자는 초점을 받은 칸에 그대로 적힌다
      if (!this.isOpen && e.code === 'KeyN') { e.preventDefault(); field.focus(); return; }
    }
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step || (typing && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) return;
    e.preventDefault();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const page = root.querySelector<HTMLButtonElement>(step > 0 ? '[data-next]' : '[data-prev]');
      if (page) { if (!page.disabled) page.click(); return; }
    }
    const all = [...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter(b => b.offsetParent);
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(at + step + all.length) % all.length]?.focus();
  }

  private button(label: string, cls: string, run: () => void, extra: Record<string, unknown> = {}): HTMLElement {
    return h('button', { class: `btn ${cls}`, onclick: () => { this.click(); run(); }, ...extra }, label);
  }
  private iconButton(name: string, label: string, run: () => void): HTMLElement {
    return h('button', { class: 'icon-btn', 'aria-label': label, title: label, onclick: () => { this.click(); run(); } }, icon(name));
  }

  // ── 난이도 ──────────────────────────────────────────────────────────────

  /** 난이도 네 칸을 box 에 채운다. */
  levels(box: Element, get: () => string, set: (v: string) => void): void {
    const all = [['random', '랜덤'] as const, ...DIFFICULTIES.map(d => [d, DIFFICULTY_LABEL[d]] as const)];
    const buttons = all.map(([id, name]) => h('button', {
      'data-level': id,
      onclick: () => { this.click(); set(id); buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.level === id))); },
    }, name));
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(all[i][0] === get())));
    box.replaceChildren(...buttons);
  }

  /** 게임 번호를 적는 칸. Enter 는 enter, Esc 는 한 단계 물러나기다. */
  numberField(enter: () => void): NumberField {
    const range = `1~${MAX_GAME_NUMBER}`;
    const input = h('input', {
      type: 'text', inputmode: 'numeric', maxlength: 5, autocomplete: 'off', enterkeyhint: 'go',
      placeholder: `번호 ${range}`, 'aria-label': `게임 번호 ${range}. 비워 두면 난이도에서 고릅니다`,
    }) as HTMLInputElement;
    const error = h('p', { class: 'error', role: 'alert', hidden: true });
    input.addEventListener('input', () => { error.hidden = true; });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); this.click(); enter(); }
      else if (e.key === 'Escape') { e.preventDefault(); if (!this.escape()) input.blur(); }
    });
    return {
      el: h('div', { class: 'number' }, input, error),
      read: () => {
        const r = parseGameNumber(input.value);
        if (r.kind === 'number') return r.value;
        if (r.kind === 'blank') return 'blank';
        error.textContent = r.message;
        error.hidden = false;
        input.focus(); input.select();
        return null;
      },
    };
  }

  // ── 묻는 창, 일시정지, 결과 ────────────────────────────────────────────

  /** 보희가 묻는다. 되돌릴 수 있는 쪽을 위에 둔다. cancel 은 Esc 와 바깥 누름이 할 일. */
  ask(face: Face, text: string, buttons: AskButton[], cancel: () => void, extra?: HTMLElement): void {
    this.show(h('div', { class: 'paper' },
      h('div', { class: 'ask' }, talk(face, text)),
      h('div', { class: 'buttons' }, extra ?? null,
        ...buttons.map((b, i) => this.button(b.label, b.kind === 'plain' ? '' : b.kind, b.run, { 'data-first': i === 0 }))),
    ), cancel, 420);
  }

  result(r: ResultInfo): void {
    const fact = (k: string, v: string): HTMLElement => h('div', {}, h('dt', {}, k), h('dd', {}, v));
    this.show(h('div', { class: 'paper' },
      h('div', { class: 'result' }, this.iconButton('exit', '나가기', r.exit),
        portrait(r.won ? 'bohee_happy' : 'jihee_ask'),
        h('h2', {}, r.won ? '모두 올렸어요!' : '다음 판은 잘될 거예요'),
        h('dl', {}, fact('판', r.game), fact('이동', `${r.moves}회`), fact('시간', r.time))),
      h('div', { class: 'buttons many' },
        this.button('새 게임', 'go', r.next, { 'data-first': true }),
        r.again && this.button('같은 판 다시 하기', '', r.again),
        this.button('난이도나 번호 고르기', '', r.pick)),
    ), null, 380);
  }

  // ── 설정 ────────────────────────────────────────────────────────────────

  settings(s: Settings, playing: boolean, act: {
    change: (patch: Partial<Settings>) => void; close: () => void; help: () => void; stats: () => void; giveUp: () => void;
  }): void {
    const again = (): void => this.settings(s, playing, act);
    const toggle = (key: 'sfx' | 'music' | 'vibrate' | 'fx' | 'logo', name: string): HTMLElement => {
      const b = h('button', { class: 'toggle', onclick: () => {
        act.change({ [key]: !s[key] }); b.setAttribute('aria-pressed', String(s[key])); this.click();
      } }, name);
      b.setAttribute('aria-pressed', String(s[key]));
      return b;
    };
    this.show(h('div', { class: 'sheet' },
      h('div', { class: 'bar' }, h('h2', {}, '설정'), this.iconButton('close', '닫기', act.close)),
      h('div', { class: 'body' },
        h('div', { class: 'toggles' }, toggle('sfx', '효과음'), toggle('music', '음악'), toggle('vibrate', '진동'), toggle('fx', '이펙트'),
          toggle('logo', '시작 로고')),
        h('button', { class: 'row', 'data-row': 'look', onclick: () => { this.click(); this.look(s, act.change, again); } }, '화면 꾸미기',
          h('small', {}, `${backgroundOf(s.bg).name} · ${frontOf(s.front).name}`), icon('next')),
        h('div', { class: 'pairs' },
          this.button('도움말', 'ghost', act.help),
          this.button('통계', 'ghost', act.stats),
          playing ? this.button('이 판 포기', 'stop', act.giveUp) : this.button('닫기', 'ghost', act.close)),
        h('p', { class: 'version' }, `버전 ${VERSION}`)),
    ), act.close, 440);
  }

  /** 화면 꾸미기: 고르는 대로 바로 바뀐다. */
  private look(s: Settings, change: (patch: Partial<Settings>) => void, back: () => void): void {
    const group = (key: 'bg' | 'front', cls: string, items: Array<{ id: string; el: Array<HTMLElement | string> }>): HTMLElement => {
      const buttons = items.map(it => h('button', { class: 'choice', 'data-pick': `${key}:${it.id}`, onclick: () => {
        this.click(); change({ [key]: it.id });
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i].id === s[key])));
      } }, ...it.el));
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(items[i].id === s[key])));
      return h('div', { class: `choices ${cls}` }, ...buttons);
    };
    this.show(h('div', { class: 'sheet' },
      h('div', { class: 'bar' }, this.iconButton('back', '뒤로', back), h('h2', {}, '화면 꾸미기')),
      h('div', { class: 'body look' },
        h('h3', {}, '카드 모양'),
        group('front', 'fronts', FRONTS.map(f => ({ id: f.id, el: [
          h('span', { class: 'trio' }, cardPic(f, 's7'), cardPic(f, 'hq')), f.name, h('small', {}, f.about)] }))),
        h('h3', {}, '배경'),
        group('bg', 'bgs', BACKGROUNDS.map(b => ({ id: b.id, el: [
          h('span', { class: 'thumb felt', style: `background-image: url(${assetUrl(bgImage(b.id))})` }), b.name] })))),
    ), back, 620);
  }

  // ── 통계 ────────────────────────────────────────────────────────────────

  /** @param clear 모두 지우는 물음을 띄운다. 지울 것이 없으면 단추도 없다. */
  stats(s: Stats, back: () => void, clear: () => void): void {
    const all = total(s), rate = (l: LevelStats): string => l.played ? `${winRate(l)}%` : '-';
    const row = (name: string, l: LevelStats): HTMLElement => h('tr', {}, h('th', { scope: 'row' }, name),
      ...[l.played, l.won, rate(l), l.bestTime === null ? '-' : formatTime(l.bestTime), l.bestMoves ?? '-'].map(v => h('td', {}, String(v))));
    this.show(h('div', { class: 'sheet' },
      h('div', { class: 'bar' }, this.iconButton('back', '뒤로', back), h('h2', {}, '통계')),
      h('div', { class: 'body' },
        h('dl', { class: 'tiles' }, ...([['둔 판', all.played], ['승률', rate(all)], ['연승', s.streak], ['최고 연승', s.bestStreak]] as const)
          .map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, String(v))))),
        h('table', { class: 'records' },
          h('thead', {}, h('tr', {}, ...['난이도', '판', '승', '승률', '최고 시간', '최소 이동'].map(t => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, row('전체', all), ...DIFFICULTIES.map(l => row(DIFFICULTY_LABEL[l], s.levels[l])))),
        h('p', { class: 'version' }, '포기하거나 두던 판을 버리면 진 판으로 셉니다.'),
        all.played > 0 && this.button('기록 지우기', 'ghost', clear)),
    ), back, 460);
  }

  // ── 도움말 ──────────────────────────────────────────────────────────────

  /**
   * page 가 -1 이면 차례. 낮은 화면에서 한 쪽이 다 들어가지 않으면 글자를 줄이지 않고 장면으로 나눈다.
   * scene 이 Infinity 면 그 쪽의 마지막 장면이다("이전"으로 넘어올 때).
   */
  help(front: Front, close: () => void, page = -1, scene = 0): void {
    const go = (p: number, at = 0): void => this.help(front, close, p, at);
    if (page < 0) {
      this.show(h('div', { class: 'paper' },
        h('div', { class: 'bar' }, h('h2', {}, '도움말'), this.iconButton('close', '닫기', close)),
        h('div', { class: 'body' }, h('div', { class: 'toc' },
          ...HELP.map((p, i) => h('button', { 'data-first': i === 0, onclick: () => { this.click(); go(i); } }, h('i', {}, String(i + 1)), p.title)))),
      ), close, 640);
      return;
    }
    const p = HELP[page], last = page === HELP.length - 1;
    // 긴 표는 낮은 화면에서 둘로 나눠 두 단에 나란히 놓거나 다음 장면으로 넘길 수 있게 한다.
    // 글이 긴 표(개인정보처리방침)는 좁고 긴 전화기에서도 한 화면을 조금 넘으므로 더 높은 화면까지 나눈다.
    const tall = window.innerHeight, wordy = (b: { rows: string[][] }): boolean => b.rows.flat().join('').length > 240;
    const blocks = p.blocks.flatMap((b): Block[] => {
      if (b.kind !== 'table' || b.rows.length < 4 || tall >= (wordy(b) ? 900 : 700)) return [b];
      // 눕힌 전화기에서 글이 긴 표는 반으로도 한 화면을 넘어서 셋으로 나누고 두 단에 걸쳐 놓는다.
      const long = tall < 480 && wordy(b);
      const size = Math.ceil(b.rows.length / (long ? 3 : 2)), parts: Block[] = [];
      for (let i = 0; i < b.rows.length; i += size) parts.push({ kind: 'table', rows: b.rows.slice(i, i + size), wide: long });
      return parts;
    }).map(b => this.block(b, front));
    const body = h('div', { class: `body help-body${blocks.length > 2 ? ' two' : ''}` }, ...blocks);
    const step = h('span', {}, `${page + 1} / ${HELP.length}`);
    let scenes = [blocks], at = 0;
    const turn = (d: number): void => {
      if (at + d >= 0 && at + d < scenes.length) draw(at + d);
      else if (d < 0) go(page - 1, page > 0 ? Infinity : 0);
      else go(last ? -1 : page + 1);
    };
    const draw = (n: number): void => {
      at = n;
      body.replaceChildren(...scenes[at]);
      step.textContent = `${page + 1} / ${HELP.length}${scenes.length > 1 ? ` (${at + 1}/${scenes.length})` : ''}`;
      const next = this.panel.querySelector('[data-next]');
      if (next) next.textContent = last && at === scenes.length - 1 ? '차례' : '다음';
    };
    this.show(h('div', { class: 'paper' },
      h('div', { class: 'bar' }, this.iconButton('back', '차례', () => go(-1)), h('h2', {}, p.title), this.iconButton('close', '닫기', close)),
      body,
      h('div', { class: 'pager' },
        this.button('이전', '', () => turn(-1), { 'data-prev': true }),
        step,
        this.button('다음', 'go', () => turn(1), { 'data-next': true, 'data-first': true })),
    ), () => go(-1), 640);
    scenes = this.scenes(body, blocks);
    draw(Math.min(scene, scenes.length - 1));
  }

  /** 넘치지 않는 데까지 차례로 담아 장면을 나눈다. 실제로 놓아 보고 잰다. O(블록 수) */
  private scenes(body: HTMLElement, blocks: HTMLElement[]): HTMLElement[][] {
    const out: HTMLElement[][] = [[]];
    body.replaceChildren();
    for (const b of blocks) {
      body.append(b);
      if (body.scrollHeight > body.clientHeight + 1 && body.childElementCount > 1) {
        body.replaceChildren(b);
        out.push([]);
      }
      out[out.length - 1].push(b);
    }
    return out;
  }

  private block(b: Block, front: Front): HTMLElement {
    if (b.kind === 'say') return talk(b.face, b.text);
    if (b.kind === 'table') {
      return h('table', { class: b.wide ? 'facts wide' : 'facts' }, ...b.rows.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v))));
    }
    const verdict = (e: Example | Run): HTMLElement =>
      h('span', {}, h('b', { class: `verdict${e.ok ? '' : ' no'}`, 'aria-label': e.ok ? '됨' : '안 됨' }), e.why);
    if (b.kind === 'runs') {
      return h('div', { class: 'examples' }, ...b.items.map(e =>
        h('div', { class: 'example' }, h('div', { class: 'run' }, ...e.cards.map(c => cardPic(front, c))), verdict(e))));
    }
    return h('div', { class: 'examples' }, ...b.items.map(e => h('div', { class: 'example' },
      h('div', { class: `pair${e.place === 'tableau' ? '' : ' up'}` }, e.on ? cardPic(front, e.on) : h('span', { class: 'slot' }), cardPic(front, e.put)),
      verdict(e))));
  }

  // ── 판 위에 잠깐 ────────────────────────────────────────────────────────

  toast(text: string, face: Face = 'bohee_tip', ms = 2200): void {
    clearTimeout(this.toastTimer);
    this.toastEl.querySelector('img')!.src = faceUrl(face);
    this.toastEl.querySelector('p')!.textContent = text;
    this.toastEl.hidden = false;
    this.toastTimer = window.setTimeout(() => { this.toastEl.hidden = true; }, ms);
  }

  /** 그림이 도장처럼 찍히고 80% 까지 또렷하게 있다가 사라진다. 움직임은 합성기가 맡는다. */
  stamp(art: 'star' | 'suits', x: number, y: number, size: number, ms: number): void {
    const el = this.stampEl;
    this.stampAnim?.cancel();
    el.src = assetUrl(`asset/img/art_fx_${art}.webp`);
    Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${size}px` });
    el.hidden = false;
    const at = 'translate(-50%,-50%)';
    const a = this.stampAnim = el.animate([
      { transform: `${at} scale(1.7) rotate(-14deg)`, opacity: 0, easing: 'cubic-bezier(.5,0,1,.6)' },
      { transform: `${at} scale(.94) rotate(0deg)`, opacity: 1, offset: 0.14 },
      { transform: `${at} scale(1) rotate(2deg)`, opacity: 1, offset: 0.22 },
      { transform: `${at} scale(1.03) rotate(8deg)`, opacity: 1, offset: 0.8 },
      { transform: `${at} scale(1.12) rotate(12deg)`, opacity: 0 },
    ], { duration: ms });
    a.onfinish = () => { el.hidden = true; };
  }
  clearStamp(): void { this.stampAnim?.cancel(); this.stampEl.hidden = true; }
}
