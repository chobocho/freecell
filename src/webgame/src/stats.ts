/**
 * stats.ts - 통계: 세는 규칙과 저장(localStorage). 화면과 판의 규칙은 모른다.
 *
 * 끝난 판만 센다. 이기면 승리, 포기하거나 두던 판을 버리고 새 게임을 하면 패배다. 한 수도 두지 않은 판은
 * 부르는 쪽(main.ts)이 거른다. "다시 하기"는 같은 판을 이어 두는 것이라 세지 않는다.
 * 게임 번호마다 난이도가 있으므로 "랜덤"으로 고른 판도 그 판의 난이도로 센다.
 */
import { DIFFICULTIES, type Difficulty } from './difficulty.js';

export interface LevelStats {
  played: number;
  won: number;
  /** 가장 빨리 이긴 시간(초). 이긴 적이 없으면 null */
  bestTime: number | null;
  /** 가장 적은 이동 횟수로 이긴 기록 */
  bestMoves: number | null;
}
export interface Stats {
  levels: Record<Difficulty, LevelStats>;
  streak: number;
  bestStreak: number;
}

export const STATS_KEY = 'freecell.stats';

const emptyLevel = (): LevelStats => ({ played: 0, won: 0, bestTime: null, bestMoves: null });
const eachLevel = (make: (l: Difficulty) => LevelStats): Stats['levels'] =>
  Object.fromEntries(DIFFICULTIES.map(l => [l, make(l)])) as Stats['levels'];
export const emptyStats = (): Stats => ({ levels: eachLevel(emptyLevel), streak: 0, bestStreak: 0 });

const less = (a: number | null, b: number | null): number | null => a === null ? b : b === null ? a : Math.min(a, b);

/** 끝난 판 하나를 더한 새 통계. win 이 null 이면 진 판이다. */
export function recordGame(s: Stats, level: Difficulty, win: { seconds: number; moves: number } | null): Stats {
  const old = s.levels[level], streak = win ? s.streak + 1 : 0;
  return {
    levels: { ...s.levels, [level]: {
      played: old.played + 1,
      won: old.won + (win ? 1 : 0),
      bestTime: win ? less(old.bestTime, Math.floor(win.seconds)) : old.bestTime,
      bestMoves: win ? less(old.bestMoves, win.moves) : old.bestMoves,
    } },
    streak,
    bestStreak: Math.max(s.bestStreak, streak),
  };
}

/** 난이도를 모두 합친 줄 */
export function total(s: Stats): LevelStats {
  return DIFFICULTIES.map(l => s.levels[l]).reduce((a, b) => ({
    played: a.played + b.played, won: a.won + b.won,
    bestTime: less(a.bestTime, b.bestTime), bestMoves: less(a.bestMoves, b.bestMoves),
  }), emptyLevel());
}

/** 승률(%). 한 판도 없으면 null. 내림이라 한 판이라도 졌으면 100 이 되지 않는다. */
export const winRate = (l: Pick<LevelStats, 'played' | 'won'>): number | null =>
  l.played ? Math.floor(l.won * 100 / l.played) : null;

export function formatTime(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
}

// ─── 저장 ──────────────────────────────────────────────────────────────────

const asObject = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string, unknown> : {};
const count = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;

/** 저장된 글자를 읽는다. 깨진 값은 그 항목만 비운다. */
export function parseStats(text: string | null): Stats {
  let raw: Record<string, unknown> = {};
  try { raw = asObject(text ? JSON.parse(text) : null); } catch { /* 깨진 저장은 버린다 */ }
  const levels = asObject(raw.levels);
  const streak = count(raw.streak) ?? 0;
  return {
    levels: eachLevel(l => {
      const r = asObject(levels[l]), played = count(r.played) ?? 0;
      return { played, won: Math.min(played, count(r.won) ?? 0), bestTime: count(r.bestTime), bestMoves: count(r.bestMoves) };
    }),
    streak,
    bestStreak: Math.max(streak, count(raw.bestStreak) ?? 0),
  };
}

/** 저장할 수 없는 창에서는 켜 둔 동안만 남는다. */
let memory = emptyStats();

/** 쓸 때마다 새로 읽는다: 다른 탭에서 끝낸 판을 덮어쓰지 않게. */
export function loadStats(): Stats {
  try { return parseStats(localStorage.getItem(STATS_KEY)); } catch { return memory; }
}
export function saveStats(s: Stats): void {
  memory = s;
  try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch { /* memory 에만 둔다 */ }
}
