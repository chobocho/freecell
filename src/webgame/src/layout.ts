/**
 * layout.ts - 판의 자리 계산. 그리기와 누르기 판정이 같은 함수를 쓴다 (DOM 을 모른다).
 *
 * 보통 화면:  [올리는 칸 4][프리셀 4]        눕힌 전화기:  올 ┌ 여덟 줄 ┐ 프
 *             [     여덟 줄     ]                          리 │         │ 리
 *                                                          는 │         │ 셀
 *                                                          칸 └         ┘ 넷
 * 프리셀은 덮인 카드도 모두 보고 두는 놀이라, 낮은 화면에서는 네 칸씩을 양옆에 세워 줄이 쓸 높이를 남긴다.
 * 어느 쪽이든 올리는 칸은 왼쪽, 프리셀은 오른쪽이다.
 */

export interface BoardLayout {
  W: number; H: number;
  cardW: number; cardH: number;
  padX: number; padY: number; colGap: number;
  /** 카드가 아래로 겹치는 간격. 긴 줄은 columnYs 가 더 줄인다. */
  stackGap: number;
  /** 네 칸이 양옆에 서 있는가 */
  side: boolean;
  topRowY: number; tableauY: number;
  foundX: number[]; foundY: number[];
  freeX: number[];  freeY: number[];
  tabX: number[];
}

/** 카드의 세로 ÷ 가로. 그림이 모두 2:3 이다. */
export const CARD_RATIO = 1.5;
/** 덮인 카드의 숫자와 무늬가 다 보이는 간격 ÷ 카드의 높이 (큰 숫자와 클래식에서 잰 값) */
export const READABLE = 0.3;
const MAX_CARD_W = 180;

export function calcLayout(W: number, H: number): BoardLayout {
  const padX = Math.max(3, Math.min(24, W * 0.012));
  const padY = Math.max(5, Math.min(20, H * 0.02));
  const side = H < 480 && W > H * 1.25;
  // 폭과 높이 가운데 모자란 쪽에 맞춘다. 가로로는 여덟(양옆에 세우면 열) 장이 들어가게.
  // 세로로는 윗줄 하나와, 열 장이 쌓여도 덮인 숫자가 다 보이는 줄이 들어가게: 1 + 1 + 9 × 0.3 = 4.7장. 양옆에 세우면 넉 장.
  const cols = side ? 10 : 8, gaps = side ? 11 : 7;      // 양옆의 네 칸은 줄에서 두 틈만큼 떨어뜨린다
  const byWidth  = (W - padX * 2) / (cols + gaps * 0.06);
  const byHeight = (side ? (H - padY * 2 - 12) / 4 : (H - padY * 3) / 4.8) / CARD_RATIO;
  const cardW  = Math.max(16, Math.floor(Math.min(MAX_CARD_W, byWidth, byHeight)));
  const cardH  = Math.floor(cardW * CARD_RATIO);
  // 높이에 맞춰 카드가 작아졌으면 남는 폭으로 줄 사이를 벌리되, 판이 양 끝으로 흩어지지 않게 막는다.
  const colGap = Math.max(2, Math.floor(Math.min((W - padX * 2 - cardW * cols) / gaps, cardW * 0.28)));

  const startX   = Math.floor((W - cardW * cols - colGap * gaps) / 2);
  const tab0     = startX + (side ? cardW + colGap * 2 : 0);
  const tabX     = Array.from({ length: 8 }, (_, i) => tab0 + i * (cardW + colGap));
  const topRowY  = Math.floor(padY);
  const tableauY = side ? topRowY : Math.floor(topRowY + cardH + Math.max(padY, cardH * 0.12));
  const down     = Array.from({ length: 4 }, (_, i) => Math.floor(topRowY + i * (cardH + 4)));
  const top      = [topRowY, topRowY, topRowY, topRowY];
  const rightX   = tabX[7] + cardW + colGap * 2;
  // 열두 장짜리 줄이 들어가는 만큼 벌리되, 너무 벌어지거나 숫자가 덮이지 않게 한다. 더 긴 줄은 columnYs 가 줄인다.
  const room     = H - tableauY - cardH - 4;
  const stackGap = Math.max(8, Math.floor(Math.max(cardH * READABLE, Math.min(cardH * 0.45, room / 11))));
  return {
    W, H, cardW, cardH, padX, padY, colGap, stackGap, side, topRowY, tableauY,
    foundX: side ? [startX, startX, startX, startX] : tabX.slice(0, 4), foundY: side ? down : top,
    freeX:  side ? [rightX, rightX, rightX, rightX] : tabX.slice(4),    freeY:  side ? down : top,
    tabX,
  };
}

/** n 장이 쌓인 줄의 카드마다 y 좌표. 줄이 화면 아래로 넘치면 간격만 고르게 줄인다. O(n) */
export function columnYs(n: number, L: BoardLayout): number[] {
  const room = L.H - L.tableauY - L.cardH - 4;
  const gap = n > 1 ? Math.max(4, Math.min(L.stackGap, room / (n - 1))) : 0;
  return Array.from({ length: n }, (_, i) => Math.round(L.tableauY + i * gap));
}
