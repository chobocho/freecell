/** suits.ts - 네 무늬의 도형 */

/** 무늬 하나를 (0, 0) 에 채운다. 글꼴의 ♠♥♦♣ 는 기기마다 크기와 색이 달라 도형으로 그린다. */
export function drawSuit(ctx: CanvasRenderingContext2D, suit: string, size: number): void {
  ctx.save();
  ctx.scale(size / 100, size / 100);
  ctx.fill(new Path2D(SUIT_PATHS[suit]));
  ctx.restore();
}

/** 가운데가 (0, 0) 이고 한 변이 100 인 무늬의 길. index.html 의 아이콘과 같은 꼴이다. */
export const SUIT_PATHS: Record<string, string> = {
  h: 'M0 46C-22 24-48 6-48-18C-48-36-36-46-23-46C-12-46-4-40 0-30C4-40 12-46 23-46C36-46 48-36 48-18C48 6 22 24 0 46Z',
  d: 'M0-50C10-30 22-14 38 0C22 14 10 30 0 50C-10 30-22 14-38 0C-22-14-10-30 0-50Z',
  s: 'M0-50C18-26 46-10 46 14C46 28 36 36 25 36C16 36 9 32 5 26C6 36 9 44 16 50H-16C-9 44-6 36-5 26C-9 32-16 36-25 36C-36 36-46 28-46 14C-46-10-18-26 0-50Z',
  c: 'M0-50A22 22 0 0 1 17-14A22 22 0 1 1 5 20C6 34 9 44 16 50H-16C-9 44-6 34-5 20A22 22 0 1 1-17-14A22 22 0 0 1 0-50Z',
};
