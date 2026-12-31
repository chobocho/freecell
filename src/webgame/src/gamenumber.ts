/**
 * gamenumber.ts - 게임 번호 칸에 적은 글자를 읽는다 (DOM 을 모른다).
 */
import { MAX_GAME_NUMBER } from './lfsr.js';

/** MS FreeCell 1~32000 가운데 풀 수 없는 단 하나의 판 */
export const UNSOLVABLE_GAMES: readonly number[] = [11982];

export type GameNumberInput =
  | { kind: 'blank' }                       // 비었다: 고른 난이도에서 뽑는다
  | { kind: 'number'; value: number }
  | { kind: 'error'; message: string };

export function parseGameNumber(text: string): GameNumberInput {
  const s = text.trim();
  if (s === '') return { kind: 'blank' };
  const n = /^\d+$/.test(s) ? Number(s) : NaN;
  if (!(n >= 1 && n <= MAX_GAME_NUMBER)) return { kind: 'error', message: `1부터 ${MAX_GAME_NUMBER} 사이의 숫자를 적어 주세요.` };
  if (UNSOLVABLE_GAMES.includes(n)) return { kind: 'error', message: `${n}번은 풀 수 없는 판이에요. 다른 번호를 적어 주세요.` };
  return { kind: 'number', value: n };
}
