// 통계: 무엇을 한 판으로 세는가, 시작 화면과 설정에서 열고 돌아가기, 지우기. 단추의 그림이 정말 읽히는가도 본다.
// 실행: ./build.sh && node tests/e2e/stats.cjs [그림을 둘 폴더]   (playwright 가 있어야 한다)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path'), fs = require('fs');
const URL_ = require('url').pathToFileURL(path.resolve(__dirname, '../../../../release/index.html')).href, OUT = process.argv[2];
if (OUT) fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  async function open(width = 374, height = 800) {
    const ctx = await browser.newContext({ viewport: { width, height } }), page = await ctx.newPage(), errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('freecell.settings', '{"sfx":false,"fx":false,"logo":false}'));
    await page.goto(URL_); await page.waitForFunction(() => document.querySelector('#bg').style.backgroundImage);
    const panel = page.locator('#panel');
    return {
      page, panel,
      press: name => panel.getByRole('button', { name, exact: true }).click(),
      /** 화면의 표에서 한 줄 */
      row: name => panel.locator('.records tbody tr', { has: page.getByRole('rowheader', { name, exact: true }) }).locator('td').allTextContents(),
      saved: () => page.evaluate(() => { const s = JSON.parse(localStorage['freecell.stats'] ?? 'null'); return s && Object.values(s.levels).map(l => `${l.played}/${l.won}`).join(' '); }),
      done: async () => { assert.deepEqual(errors, []); await ctx.close(); },
    };
  }
  const tests = {
    async '처음에는 비어 있고, 시작 화면과 설정에서 열면 그리로 돌아간다'() {
      const g = await open();
      await g.page.click('#start-stats');
      assert.deepEqual(await g.row('전체'), ['0', '0', '-', '-', '-']);
      assert.equal(await g.panel.getByRole('button', { name: '기록 지우기' }).count(), 0, '지울 것이 없다');
      await g.page.keyboard.press('Escape');
      assert.ok(await g.page.isVisible('#start-overlay') && !(await g.page.isVisible('#modal')));
      await g.page.click('#overlay-start-btn'); await g.page.click('#btn-settings'); await g.press('통계');
      const time = await g.page.textContent('#timer-value'); await g.page.waitForTimeout(1300);
      assert.equal(await g.page.textContent('#timer-value'), time, '보는 동안 시계가 멈춘다');
      await g.panel.getByRole('button', { name: '뒤로' }).click();
      assert.equal(await g.panel.locator('.toggles').count(), 1, '설정으로 돌아간다');
      await g.page.keyboard.press('Escape'); assert.equal(await g.page.isVisible('#modal'), false);
      await g.done();
    },
    async '두던 판을 포기하거나 버리면 패, 두지 않은 판과 다시 하기는 세지 않는다'() {
      const g = await open(), { page } = g, key = k => page.keyboard.press(k);
      await page.click('[data-level=easy]'); await page.click('#overlay-start-btn');
      await key('n'); await g.press('새 게임'); assert.equal(await g.saved(), null, '한 수도 두지 않음');
      await key('1'); await key('u'); await page.click('#btn-restart'); await g.press('다시 하기');
      await page.waitForFunction(() => document.getElementById('moves-value').textContent === '0' && !document.getElementById('btn-pause').disabled);
      assert.equal(await g.saved(), null, '다시 하기');
      await key('1'); await key('u'); await key('n'); await g.press('새 게임'); assert.equal(await g.saved(), '1/0 0/0 0/0', '버림');
      await key('1'); await key('u'); await page.click('#btn-settings'); await g.press('이 판 포기'); await g.press('포기');
      await page.waitForSelector('.result'); assert.equal(await g.saved(), '2/0 0/0 0/0', '포기');
      await g.press('새 게임'); assert.equal(await g.saved(), '2/0 0/0 0/0', '끝난 판을 또 세지 않는다');
      await g.done();
    },
    async '저장된 판: 이어하면 세지 않고, 시작 화면에서 새 게임을 하면 패'() {
      const g = await open(), { page } = g;
      await page.click('[data-level=hard]'); await page.click('#overlay-start-btn'); await page.keyboard.press('1'); await page.keyboard.press('u');
      await page.click('#btn-pause'); await page.waitForTimeout(300); await page.reload();
      await page.click('#overlay-continue-btn'); await page.waitForFunction(() => document.getElementById('moves-value').textContent === '1');
      assert.equal(await g.saved(), null, '이어하기');
      await page.click('#btn-pause'); await page.waitForTimeout(300); await page.reload();
      await page.waitForSelector('#overlay-continue-btn:visible'); await page.click('[data-level=easy]'); await page.click('#overlay-start-btn');
      assert.equal(await g.saved(), '0/0 0/0 1/0', '버린 판의 난이도로 센다');
      await g.done();
    },
    async '적힌 값과 지우기'() {
      const g = await open(), { page } = g;
      await page.evaluate(() => localStorage.setItem('freecell.stats', JSON.stringify({ streak: 2, bestStreak: 7, levels: {
        easy: { played: 20, won: 15, bestTime: 143, bestMoves: 98 }, medium: { played: 9, won: 4, bestTime: 251, bestMoves: 117 },
        hard: { played: 3, won: 0, bestTime: null, bestMoves: null } } })));
      await page.click('#start-stats');
      assert.deepEqual(await g.row('전체'), ['32', '19', '59%', '2:23', '98']);
      assert.deepEqual(await g.row('상'), ['3', '0', '0%', '-', '-']);
      assert.deepEqual(await g.panel.locator('.tiles dd').allTextContents(), ['32', '59%', '2', '7']);
      await g.press('기록 지우기'); await g.press('그대로 두기'); assert.equal((await g.row('전체'))[0], '32');
      await g.press('기록 지우기'); await g.press('지우기'); assert.deepEqual(await g.row('전체'), ['0', '0', '-', '-', '-']);
      await g.done();
    },
    async '단추의 그림 10가지가 모두 읽히고 보인다'() {
      const g = await open();
      const r = await g.page.evaluate(() => Promise.all([...document.querySelectorAll('symbol image')].map(async i => {
        const img = new Image(); img.src = i.getAttribute('href'); await img.decode(); return img.naturalWidth;
      })));
      assert.deepEqual(r, Array(10).fill(128));
      const used = await g.page.evaluate(() => [...document.querySelectorAll('svg use')].every(u => document.querySelector(u.getAttribute('href'))));
      assert.ok(used); await g.done();
    },
  };
  // 여러 크기에서 넘치거나 스크롤이 생기지 않는가
  for (const [w, h] of [[344, 882], [374, 800], [360, 640], [844, 390], [667, 331], [374, 420], [1920, 1080], [1080, 1920]]) {
    tests[`크기 ${w}x${h}`] = async () => {
      const g = await open(w, h);
      await g.page.evaluate(() => localStorage.setItem('freecell.stats', JSON.stringify({ streak: 12, bestStreak: 128, levels: Object.fromEntries(
        ['easy', 'medium', 'hard'].map(l => [l, { played: 2345, won: 1999, bestTime: 3725, bestMoves: 1160 }])) })));
      await g.page.click('#start-stats');
      if (OUT) await g.page.screenshot({ path: path.join(OUT, `stats_${w}x${h}.png`) });
      const r = await g.page.evaluate(() => {
        const b = document.querySelector('#panel .body'), p = document.getElementById('panel').getBoundingClientRect();
        return { wide: b.scrollWidth - b.clientWidth, tall: b.scrollHeight - b.clientHeight, out: p.left < 0 || p.right > innerWidth + 1 || p.bottom > innerHeight + 1,
          cut: [...b.querySelectorAll('dt, dd, button')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent) };
      });
      assert.deepEqual({ ...r, tall: 0 }, { wide: 0, tall: 0, out: false, cut: [] });
      if (h > 480) assert.ok(r.tall <= 1, `스크롤 ${r.tall}px`);      // 아주 낮은 화면에서는 손가락으로 밀어 본다
      await g.done();
    };
  }
  const names = Object.keys(tests), all = await Promise.allSettled(names.map(n => tests[n]()));
  await browser.close();
  all.forEach((r, i) => { console.log(`${r.status === 'rejected' ? '실패' : '통과'}: ${names[i]}`); if (r.status === 'rejected') { console.log('  ' + r.reason.message); process.exitCode = 1; } });
})();
