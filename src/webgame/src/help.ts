/**
 * help.ts - 도움말의 글 (DOM 을 모르는 자료). 처음 하는 지희가 묻고, 아는 보희가 답한다.
 *
 * 한 쪽은 다섯 마디까지, 한마디는 네 문장까지, 한 문장은 44자까지다. 예시의 ○/✕ 와 옮길 수 있는 장수는
 * tests/ui-modules.test.mjs 가 진짜 규칙 함수로 확인하므로, 규칙과 다르게 적으면 시험이 실패한다.
 */
import { FreecellGame } from './freecell.js';
import { UNSOLVABLE_GAMES } from './gamenumber.js';
import { MAX_GAME_NUMBER } from './lfsr.js';

export type Face = `jihee_${'ask' | 'pad' | 'wow' | 'good'}` | `bohee_${'tip' | 'book' | 'happy' | 'think'}`;
export const isJihee = (f: Face): boolean => f.startsWith('jihee');

/** 카드 이름은 무늬(s h d c)와 숫자(a 2…10 j q k). on 이 null 이면 빈 자리. */
export interface Example { place: 'tableau' | 'foundation' | 'freecell'; on: string | null; put: string; ok: boolean; why: string }
/** 이어진 카드를 한꺼번에 옮기는 예시. cells 는 빈 프리셀, cols 는 빈 줄의 수. */
export interface Run { cards: string[]; cells: number; cols: number; ok: boolean; why: string }
export type Block =
  | { kind: 'say'; face: Face; text: string }
  | { kind: 'examples'; items: Example[] }
  | { kind: 'runs'; items: Run[] }
  | { kind: 'table'; rows: Array<[string, string]>; wide?: boolean };
export interface HelpPage { title: string; blocks: Block[] }

const say = (face: Face, text: string): Block => ({ kind: 'say', face, text });
const table = (...rows: Array<[string, string]>): Block => ({ kind: 'table', rows });
const examples = (...items: Example[]): Block => ({ kind: 'examples', items });

export const PRIVACY_TITLE = '개인정보처리방침', PRIVACY_URL = 'chobocho.tistory.com/2461550';

/** 한꺼번에 옮길 수 있는 장수. 게임이 쓰는 그 함수로 센다. */
const rules = new FreecellGame();
const most = (cells: number, cols: number): number => rules.maxMovableCount(cells, cols);
const run = (cards: string[], cells: number, cols: number): Run => ({
  cards, cells, cols, ok: cards.length <= most(cells, cols),
  why: `빈 프리셀 ${cells}칸${cols ? `, 빈 줄 ${cols}개` : ''}: ${most(cells, cols)}장까지`,
});

export const HELP: HelpPage[] = [
  { title: '무엇을 하는 놀이일까', blocks: [
    say('jihee_ask', '카드가 모두 앞을 보고 있네. 어떻게 하면 이기는 거야?'),
    say('bohee_tip', '왼쪽의 네 칸에 카드 52장을 모두 올리면 이겨. 한 칸에는 같은 무늬만 올려. A부터 K까지 차례대로 쌓으면 돼.'),
    examples(
      { place: 'foundation', on: null, put: 'ha', ok: true, why: '빈 칸은 A부터' },
      { place: 'foundation', on: 'ha', put: 'h2', ok: true, why: 'A 다음은 2' },
      { place: 'foundation', on: 'ha', put: 'd2', ok: false, why: '무늬가 다름' },
    ),
    say('jihee_good', '줄 속에 묻힌 A부터 꺼내면 되겠다!'),
  ] },
  { title: '여덟 줄에 놓기', blocks: [
    say('jihee_ask', '아래쪽 줄에는 아무 카드나 놓아도 돼?'),
    say('bohee_book', '색이 다르고 숫자가 하나 작은 카드만 놓을 수 있어. 빨강과 검정이 번갈아 나오면 맞아.'),
    examples(
      { place: 'tableau', on: 's8', put: 'h7', ok: true, why: '검정 8에 빨강 7' },
      { place: 'tableau', on: 's8', put: 'c7', ok: false, why: '색이 같음' },
      { place: 'tableau', on: 's8', put: 'h6', ok: false, why: '7을 건너뜀' },
    ),
    say('bohee_tip', '줄에서는 다른 카드에 덮이지 않은 끝 카드부터 움직일 수 있어.'),
  ] },
  { title: '프리셀은 잠깐 두는 자리', blocks: [
    say('jihee_wow', '끝 카드를 치우고 싶은데 맞는 자리가 없어!'),
    say('bohee_tip', '오른쪽의 네 칸이 프리셀이야. 아무 카드나 한 칸에 한 장씩 잠깐 둘 수 있어.'),
    examples(
      { place: 'freecell', on: null, put: 'hq', ok: true, why: '빈 칸에는 아무나' },
      { place: 'freecell', on: 'hq', put: 's5', ok: false, why: '한 칸에 한 장' },
    ),
    say('bohee_think', '네 칸이 다 차면 꼼짝하기 어려워. 넣기 전에 언제 다시 꺼낼지 생각해 봐.'),
  ] },
  { title: '빈 줄 쓰기', blocks: [
    say('jihee_ask', '한 줄을 다 비우면 어떻게 돼?'),
    say('bohee_happy', '좋은 일이야! 빈 줄에는 아무 카드나 놓을 수 있어.'),
    examples(
      { place: 'tableau', on: null, put: 'd5', ok: true, why: '5도 됨' },
      { place: 'tableau', on: null, put: 'sk', ok: true, why: 'K도 됨' },
    ),
    say('bohee_think', '프리셀보다 빈 줄이 더 귀해. 빈 줄에는 카드를 이어서 여러 장 쌓을 수 있거든.'),
  ] },
  { title: '여러 장을 한꺼번에', blocks: [
    say('jihee_wow', '이어진 카드 세 장을 끌었는데 안 옮겨져!'),
    say('bohee_book', '한꺼번에 옮길 장수는 빈 자리가 정해. 빈 프리셀의 수에 하나를 더한 만큼 옮길 수 있어. 빈 줄이 하나 있을 때마다 두 배가 돼.'),
    { kind: 'runs', items: [run(['s8', 'h7', 'c6'], 2, 0), run(['s8', 'h7', 'c6'], 1, 0), run(['s8', 'h7', 'c6'], 1, 1)] },
    say('bohee_tip', '빈 줄로 옮길 때는 놓을 그 줄은 세지 않아.'),
    table(
      ['빈 프리셀 4칸', `${most(4, 0)}장, 빈 줄이 하나 있으면 ${most(4, 1)}장`],
      ['빈 프리셀 2칸', `${most(2, 0)}장, 빈 줄이 하나 있으면 ${most(2, 1)}장`],
      ['빈 프리셀 없음', `${most(0, 0)}장, 빈 줄이 하나 있으면 ${most(0, 1)}장`],
    ),
  ] },
  { title: '손과 마우스로 옮기기', blocks: [
    say('jihee_ask', '카드는 어떻게 옮겨?'),
    say('bohee_tip', '카드를 잡고 끌어서 놓으면 돼. 놓을 수 있는 자리에 오면 테두리가 빛나.'),
    table(
      ['끌어서 놓기', '카드 옮기기. 맞지 않는 자리면 제자리로 돌아감'],
      ['두 번 누르기', '그 줄이나 프리셀의 끝 카드를 왼쪽 칸으로 올림'],
      ['여러 장 끌기', '이어진 카드 가운데 옮기고 싶은 첫 장을 잡음'],
      ['저절로 올리기', '남은 카드를 모두 올릴 수 있게 되면 스스로 끝까지 올림'],
    ),
  ] },
  { title: '단추', blocks: [
    say('jihee_ask', '잘못 옮겼어. 되돌릴 수 있어?'),
    say('bohee_happy', '되돌리기를 누르면 한 수씩 돌아가. 처음까지 돌아갈 수도 있어.'),
    table(
      ['새 게임', '난이도나 게임 번호를 고르고 새 판을 시작'],
      ['다시 하기', '같은 카드 배열로 처음부터'],
      ['되돌리기', '방금 둔 수를 무름'],
      ['올리기', '왼쪽 칸에 올릴 수 있는 카드를 모두 올림'],
      ['톱니바퀴', '소리, 배경, 카드 모양, 이펙트, 통계, 포기'],
      ['끝의 연출', '판을 누르거나 아무 글쇠나 누르면 건너뜀'],
      ['나가기', '게임을 닫을지 물어봄. 하던 판은 저장됨'],
      ['뒤로 가기', '열린 창을 하나씩 닫고, 없으면 나갈지 물어봄'],
    ),
  ] },
  { title: '글쇠로 하기', blocks: [
    say('jihee_pad', '마우스 없이 글쇠로도 할 수 있어?'),
    say('bohee_tip', '옮길 자리의 글쇠를 누르고, 놓을 자리의 글쇠를 눌러. Ctrl을 누르고 있으면 어느 글쇠인지 판에 보여.'),
    table(
      ['1 ~ 8', '여덟 줄. 숫자 글쇠판도 됨'], ['Q W E R', '왼쪽의 올리는 네 칸'], ['U I O P', '오른쪽의 프리셀 네 칸'],
      ['Enter', '고른 카드를 왼쪽 칸으로 올림'], ['A', '올릴 수 있는 카드를 모두 올림'], ['Z', '되돌리기'],
      ['N', '새 게임'], ['Space', '일시정지'], ['Esc', '고른 것 취소, 창 닫기'], ['F1', '도움말'],
    ),
  ] },
  { title: '난이도와 게임 번호', blocks: [
    say('jihee_wow', '너무 어려워. 쉬운 판은 없어?'),
    say('bohee_tip', '새 게임을 누를 때 하, 중, 상 가운데 골라 봐. 랜덤은 셋을 섞어서 내줘.'),
    say('jihee_ask', '번호 칸은 비워 둬도 돼?'),
    say('bohee_happy', '비워 두면 알아서 골라 줘. 같은 번호는 언제나 같은 배열이야. 친구와 같은 판으로 겨뤄 볼 수도 있어.'),
    table(
      ['게임 번호', `1 ~ ${MAX_GAME_NUMBER}. 윈도우 프리셀의 번호와 배열이 같음`],
      ['빠진 번호', `${UNSOLVABLE_GAMES.join(', ')}번은 풀 수 없어서 고를 수 없음`],
      ['시작 로고', '게임을 켤 때 나오는 로고를 켜고 끔. 로고는 아무 데나 눌러 넘길 수 있음'],
      ['화면 꾸미기', '배경 2가지, 카드 모양 3가지'],
      ['통계', '설정과 시작 화면에서 봄. 포기하거나 두던 판을 버리면 진 판으로 셈'],
    ),
  ] },
  { title: '저장과 만든 것', blocks: [
    say('jihee_ask', '하다가 창을 닫으면 처음부터 다시 해야 해?'),
    say('bohee_happy', '아니야. 한 수마다 저절로 저장돼. 다시 열고 이어하기를 누르면 그대로 이어져.'),
    table(
      ['저장하는 곳', '지금 쓰는 기기에만 저장합니다. 어디로도 보내지 않습니다.'],
      ['그림', '카드, 캐릭터, 단추, 이펙트 그림은 AI로 만들었습니다. 클래식 카드는 처음부터 쓰던 그림입니다.'],
      ['소리', '효과음과 음악은 코드로 만든 소리입니다.'],
      ['글꼴', 'Noto Sans KR (SIL Open Font License 1.1)'],
    ),
  ] },
  // 블로그의 방침(원본은 store/privacy_policy.md)과 같은 내용이어야 한다. 구글 플레이는 앱 안에서도 방침을 볼 수 있게 하라고 한다.
  { title: PRIVACY_TITLE, blocks: [
    say('jihee_ask', '내 정보는 어디로 가?'),
    say('bohee_book', '아무 데도 가지 않아. 게임의 기록은 이 기기에만 남아.'),
    table(
      ['시행일', '2027년 1월 2일부터 적용합니다.'],
      ['수집', '개인정보를 수집하지 않습니다. 가입, 광고, 결제, 이용 분석이 없습니다.'],
      ['전송', '게임은 어떤 정보도 밖으로 보내지 않습니다. 안드로이드 앱에는 인터넷 접속 권한이 없습니다.'],
      ['기기에 저장', '두던 판, 통계, 설정을 이 기기에만 저장합니다.'],
      ['백업', '안드로이드의 백업을 켜 두었다면 내 Google 계정에 백업될 수 있습니다. 개발자는 볼 수 없습니다.'],
      ['권한', '진동만 씁니다. 설정에서 끌 수 있습니다.'],
      ['Google Play', 'Google이 자체 방침에 따라 설치와 오류 정보를 처리하고, 그 통계를 개발자에게 보여 줄 수 있습니다.'],
      ['삭제', '앱이나 사이트의 데이터를 지우거나 앱을 삭제하면 지워집니다. 통계는 통계 화면에서도 지울 수 있습니다.'],
      ['전문과 문의', PRIVACY_URL],
    ),
  ] },
];
