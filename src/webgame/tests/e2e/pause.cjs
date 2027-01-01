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
  /** 가려지면(다른 앱이나 탭으로 가기, 화면 끄기) 저절로 멈추고, 가려진 동안의 시간은 더하지 않는다. 헤드리스라 가려진 척한다. */
  async function away() {
    const page = await browser.newPage({ viewport: { width: 374, height: 800 } });
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => localStorage.setItem('freecell.settings', '{"sfx":false,"fx":false,"logo":false}'));
    await page.goto(URL_);
    const show = visible => page.evaluate(v => {
      for (const [k, value] of [['visibilityState', v ? 'visible' : 'hidden'], ['hidden', !v]]) Object.defineProperty(document, k, { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, visible);
    const open = () => page.evaluate(() => !document.getElementById('modal').classList.contains('hidden'));
    const time = () => page.textContent('#timer-value'), resume = page.locator('#panel').getByRole('button', { name: '계속하기', exact: true });
    await show(false); await show(true);
    assert.equal(await open(), false, '시작 화면에서는 아무것도 뜨지 않는다');
    await page.click('#overlay-start-btn'); await page.waitForTimeout(1500);
    // 첫째 줄의 맨 위 카드를 끌던 중에 가려진다
    const box = await page.evaluate(() => { const r = document.getElementById('game-canvas').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const dragging = () => page.evaluate(() => document.getElementById('game-canvas').classList.contains('dragging'));
    for (let y = box.y + box.h * 0.8; y > box.y && !(await dragging()); y -= 12) { await page.mouse.up(); await page.mouse.move(box.x + 20, y); await page.mouse.down(); }
    assert.ok(await dragging(), '카드를 잡음');
    await page.mouse.move(box.x + 120, box.y + box.h * 0.6, { steps: 3 });
    await show(false);
    const at = await time();
    assert.equal(await dragging(), false, '끌던 카드를 놓는다');
    await page.waitForTimeout(2500); await show(true); await page.mouse.up();
    assert.ok(await open(), '돌아오면 일시정지 창이 떠 있다');
    assert.equal(await time(), at, '가려진 동안 시계가 멈춘다');
    assert.ok(await blur(page) >= 12, '판이 흐리다');
    assert.equal(await page.textContent('#moves-value'), '0', '카드가 옮겨지지 않는다');
    if (OUT) await page.screenshot({ path: path.join(OUT, 'away.png') });
    await resume.click();
    await page.waitForTimeout(1300);
    assert.ok(!(await open()) && await time() !== at, '계속하기를 누르면 이어진다');
    await page.close(); console.log('통과: 가려지면 일시정지');
  }
  const all = await Promise.allSettled([...[[374, 800], [844, 390], [1920, 1080]].map(s => check(...s)), away()]);
  await browser.close();
  for (const r of all) if (r.status === 'rejected') { console.log('실패: ' + r.reason.message); process.exitCode = 1; }
})();
