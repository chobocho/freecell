// 시작 로고: 먼저 나오고, 저절로 걷히고, 눌러 넘길 수 있고(밑의 단추는 눌리지 않는다), 끄면 나오지 않는다.
// 실행: ./build.sh && node tests/e2e/logo.cjs   (playwright 가 있어야 한다)
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path');
const URL_ = 'file://' + path.resolve(__dirname, '../../../../release/index.html'), KEY = 'freecell.settings';

(async () => {
  const browser = await chromium.launch();
  async function open(settings, opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 374, height: 800 }, ...opts }), page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    if (settings !== undefined) await ctx.addInitScript(([k, v]) => { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, [KEY, settings]);
    await page.goto(URL_);
    return { ctx, page, errors };
  }
  const up = page => page.evaluate(() => !!document.querySelector('#splash:not(.out)'));
  const gone = page => page.waitForSelector('#splash', { state: 'detached', timeout: 8000 });
  /** 시작 화면이고 아무 창도 열리지 않았다 */
  const fresh = page => page.evaluate(() => !document.getElementById('start-overlay').classList.contains('hidden') && document.getElementById('modal').classList.contains('hidden'));
  const tests = {
    async '저절로 걷히고 시작 화면이 나온다'() {
      const { ctx, page, errors } = await open();
      const s = await page.evaluate(() => { const i = document.querySelector('#splash img'), r = i.getBoundingClientRect(); return { w: i.naturalWidth, cover: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2).id }; });
      assert.deepEqual(s, { w: 1200, cover: 'splash' });
      const t = await page.evaluate(() => document.querySelector('#splash img').getAnimations()[0].currentTime);
      if (t < 1200) { await page.waitForTimeout(600); assert.ok(await up(page), '너무 일찍 걷혔다'); }
      await gone(page); assert.ok(await fresh(page)); assert.deepEqual(errors, []); await ctx.close();
    },
    async '밑에 버전이 보이고, 그림의 글자와 겹치지 않는다'() {
      const v = require('../../package.json').version;
      for (const [width, height] of [[374, 800], [344, 882], [844, 390], [667, 331], [374, 420], [1920, 1080]]) {
        const { ctx, page } = await open(undefined, { viewport: { width, height } }), at = `${width}x${height}`;
        const s = await page.evaluate(() => {
          const img = document.querySelector('#splash img'), p = document.querySelector('#splash p');
          for (const e of [img, p]) e.getAnimations()[0].currentTime = 1999;                 // 다 커진 때
          const i = img.getBoundingClientRect(), r = p.getBoundingClientRect(), c = getComputedStyle(p);
          return { text: p.textContent, opacity: c.opacity, size: parseFloat(c.fontSize), art: i.top + i.height * .92, x: r.left, right: r.right, top: r.top, bottom: r.bottom };
        });
        assert.equal(s.text, `chobocho.com · 버전 ${v}`); assert.equal(s.opacity, '1'); assert.ok(s.size >= 12);
        assert.ok(s.art <= s.top, `${at} 그림과 겹침: ${s.art} > ${s.top}`);                    // 그림의 아래 8%는 바탕뿐이다
        assert.ok(s.x >= 0 && s.right <= width && s.bottom <= height, `${at} 화면 밖`);
        await ctx.close();
      }
    },
    async '누르면 넘어가고, 밑에 있던 단추는 눌리지 않는다'() {
      for (const touch of [false, true]) {
        const { ctx, page, errors } = await open(undefined, { hasTouch: touch });
        const b = await page.locator('#start-settings').boundingBox(), at = [b.x + b.width / 2, b.y + b.height / 2];
        // 두 번 잇달아 눌러도(두 번째는 옅어지는 동안) 설정이 열리지 않는다
        for (let i = 0; i < 2; i++) await (touch ? page.touchscreen.tap(...at) : page.mouse.click(...at));
        await gone(page); assert.ok(await fresh(page)); assert.deepEqual(errors, []);
        await page.mouse.click(...at); assert.equal(await fresh(page), false, '걷힌 뒤에는 설정이 열린다'); await ctx.close();
      }
    },
    async '글쇠로 넘어가고, 그 글쇠는 밑의 화면에 가지 않는다'() {
      for (const key of ['F1', 'Enter', 'n']) {
        const { ctx, page } = await open(); await page.keyboard.press(key);
        await page.waitForFunction(() => !document.querySelector('#splash:not(.out)'), null, { timeout: 1500 });
        await gone(page); assert.ok(await fresh(page), key); await ctx.close();
      }
    },
    async '설정에서 끄면 다음부터 나오지 않고, 켜면 다시 나온다'() {
      const { ctx, page } = await open(); await page.click('#splash'); await gone(page);
      const flip = async want => { await page.click('#start-settings'); const b = page.locator('.toggle:has-text("시작 로고")'); await b.click(); assert.equal(await b.getAttribute('aria-pressed'), want); await page.reload(); };
      await flip('false'); assert.equal(await page.locator('#splash').count(), 0); assert.ok(await fresh(page));
      await flip('true'); assert.ok(await up(page)); await ctx.close();
    },
    async '깨진 저장과 로고가 없던 때의 저장에서는 나온다'() {
      for (const v of ['{깨짐', '{"fx":true}', 'null']) { const { ctx, page } = await open(v); assert.ok(await up(page), v); await gone(page); await ctx.close(); }
    },
    async '로고가 떠 있을 때 뒤로 가면 로고만 걷힌다'() {
      const { ctx, page } = await open(); await page.click('#splash'); await gone(page);
      await page.reload(); assert.ok(await up(page));                    // 쌓아 둔 기록은 새로 고쳐도 남는다
      await page.evaluate(() => history.back()); await gone(page); assert.ok(await fresh(page)); await ctx.close();
    },
    async '움직임 줄이기에서는 커지지 않고 제시간에 걷힌다'() {
      const { ctx, page } = await open(undefined, { reducedMotion: 'reduce' });
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#splash img')).transform), 'none');
      await gone(page); assert.ok(await fresh(page)); await ctx.close();
    },
  };
  let bad = 0;
  for (const [n, f] of Object.entries(tests)) try { await f(); console.log('통과: ' + n); } catch (e) { bad++; console.log(`실패: ${n}\n  ${e.message}`); }
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
