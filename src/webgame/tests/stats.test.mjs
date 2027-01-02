// 통계: 세는 규칙과 저장. 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyStats, formatTime, parseStats, recordGame, total, winRate } from '../dist/stats.js';
import { DIFFICULTIES } from '../dist/difficulty.js';

test('통계: 이긴 판은 승리와 기록을, 진 판은 판 수만 늘린다', () => {
  let s = emptyStats();
  s = recordGame(s, 'easy', { seconds: 200.9, moves: 130 });
  s = recordGame(s, 'easy', null);
  assert.deepEqual(s.levels.easy, { played: 2, won: 1, bestTime: 200, bestMoves: 130 });
  assert.deepEqual(s.levels.hard, { played: 0, won: 0, bestTime: null, bestMoves: null });
});

test('통계: 최고 기록은 시간과 이동을 따로, 더 나을 때만 바꾼다', () => {
  let s = recordGame(emptyStats(), 'hard', { seconds: 300, moves: 150 });
  s = recordGame(s, 'hard', { seconds: 250, moves: 180 });
  s = recordGame(s, 'hard', { seconds: 400, moves: 140 });
  assert.deepEqual([s.levels.hard.bestTime, s.levels.hard.bestMoves], [250, 140]);
});

test('통계: 연승은 난이도를 가리지 않고 이어지고, 지면 끊기되 최고는 남는다', () => {
  const win = { seconds: 100, moves: 100 };
  let s = emptyStats();
  for (const l of DIFFICULTIES) s = recordGame(s, l, win);
  assert.deepEqual([s.streak, s.bestStreak], [3, 3]);
  s = recordGame(s, 'hard', null);
  assert.deepEqual([s.streak, s.bestStreak], [0, 3]);
  s = recordGame(s, 'easy', win);
  assert.deepEqual([s.streak, s.bestStreak], [1, 3]);
});

test('통계: 기록해도 받은 값은 바뀌지 않는다', () => {
  const s = emptyStats();
  recordGame(s, 'easy', { seconds: 1, moves: 1 });
  assert.deepEqual(s, emptyStats());
});

test('통계: 전체는 난이도 셋의 합이고 기록은 그중 가장 좋은 것이다', () => {
  let s = recordGame(emptyStats(), 'easy', { seconds: 90, moves: 120 });
  s = recordGame(s, 'hard', { seconds: 200, moves: 99 });
  s = recordGame(s, 'medium', null);
  assert.deepEqual(total(s), { played: 3, won: 2, bestTime: 90, bestMoves: 99 });
  assert.deepEqual(total(emptyStats()), { played: 0, won: 0, bestTime: null, bestMoves: null });
});

test('통계: 승률은 내림이라, 한 판이라도 졌으면 100%가 아니다', () => {
  assert.equal(winRate({ played: 0, won: 0 }), null);
  assert.equal(winRate({ played: 3, won: 2 }), 66);
  assert.equal(winRate({ played: 1000, won: 999 }), 99);
  assert.equal(winRate({ played: 5, won: 5 }), 100);
});

test('통계: 저장했다 읽으면 그대로이고, 깨진 값은 그 항목만 비운다', () => {
  let s = recordGame(emptyStats(), 'easy', { seconds: 90, moves: 120 });
  s = recordGame(s, 'medium', null);
  assert.deepEqual(parseStats(JSON.stringify(s)), s);
  for (const bad of [null, '', '{깨짐', '[]', '3', 'null']) assert.deepEqual(parseStats(bad), emptyStats(), String(bad));
  const odd = parseStats('{"levels":{"easy":{"played":2,"won":9,"bestTime":-4,"bestMoves":"x"},"hard":7},"streak":1.5,"bestStreak":3}');
  assert.deepEqual(odd.levels.easy, { played: 2, won: 2, bestTime: null, bestMoves: null });   // 이긴 판이 한 판보다 많을 수 없다
  assert.deepEqual(odd.levels.hard, emptyStats().levels.hard);
  assert.deepEqual([odd.streak, odd.bestStreak], [0, 3]);
});

test('시간: 분과 초로 적는다', () => {
  assert.deepEqual([0, 59.9, 60, 605, 3661].map(formatTime), ['0:00', '0:59', '1:00', '10:05', '61:01']);
});
