// 시계가 멈춘 동안 판이 흐려지는가: 멈춘 채 수를 궁리할 수 없게. 창을 닫으면 다시 또렷하다.
// 실행: ./build.sh && node tests/e2e/pause.cjs [그림을 둘 폴더]   (playwright 가 있어야 한다)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path'), fs = require('fs');
const URL_ = 'file://' + path.resolve(__dirname, '../../../../release/index.html'), OUT = process.argv[2];
if (OUT) fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const blur = page => page.evaluate(() => Number(/blur\(([\d.]+)px\)/.exec(getComputedStyle(document.getElementById('game-canvas')).filter)?.[1] ?? 0));
  async function check(width, height) {
    const page = await browser.newPage({ viewport: { width, height } }), at = `${width}x${height}`, errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', e => errors.push(String(e)));
    await page.addInitScript(() => localStorage.setItem('freecell.settings', '{"sfx":false,"fx":false,"logo":false}'));
    await page.goto(URL_);
    await page.fill('#start-overlay .number input', '1'); await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    assert.equal(await blur(page), 0, `${at} 두는 중`);
    for (const id of ['pause', 'settings', 'new', 'restart', 'exit']) {
      await page.click(`#btn-${id}`);
      assert.ok(await blur(page) >= 12, `${at} ${id}: 흐려지지 않음`);
      if (OUT) await page.screenshot({ path: path.join(OUT, `${id}_${at}.png`) });
      await page.keyboard.press('Escape');
      assert.equal(await blur(page), 0, `${at} ${id}: 닫은 뒤`);
    }
    assert.deepEqual(errors, []); await page.close(); console.log('통과: ' + at);
  }
  const all = await Promise.allSettled([[374, 800], [844, 390], [1920, 1080]].map(s => check(...s)));
  await browser.close();
  for (const r of all) if (r.status === 'rejected') { console.log('실패: ' + r.reason.message); process.exitCode = 1; }
})();
