// 화면 찍기: node tests/e2e/shots.cjs <폴더>  (먼저 build.sh)
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const OUT = process.argv[2], URL = require('url').pathToFileURL(path.resolve(__dirname, '../../../../release/index.html')).href;
const SIZES = [[344, 882], [882, 344], [832, 750], [750, 832], [1920, 1080], [1080, 1920], [360, 640], [374, 800], [844, 390], [374, 420], [667, 331]];
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  const bad = [];
  await Promise.all([0, 1, 2, 3].map(async k => {
    for (let i = k; i < SIZES.length; i += 4) {
      const [w, h] = SIZES[i], page = await browser.newPage({ viewport: { width: w, height: h } });
      const shot = n => page.screenshot({ path: path.join(OUT, `${n}_${w}x${h}.png`) });
      page.on('pageerror', e => bad.push(`${w}x${h} ${e}`));
      page.on('request', r => { if (/^(https?|file):/.test(r.url()) && r.url() !== URL) bad.push('request ' + r.url()); });
      page.setDefaultTimeout(8000);
      await page.goto(URL); await page.waitForTimeout(500);
      await shot('0logo'); await page.click('#splash'); await page.waitForSelector('#splash', { state: 'detached' });
      /** 눌러야 할 것이 화면 안에 있고 서로 7px 넘게 떨어져 있는가 */
      const check = async (name, scrollOk) => {
        const r = await page.evaluate(() => {
          const top = !document.getElementById('modal').classList.contains('hidden') ? document.getElementById('panel')
            : !document.getElementById('start-overlay').classList.contains('hidden') ? document.getElementById('start-overlay') : document.getElementById('app');
          const bs = [...top.querySelectorAll('button, input')].filter(b => b.offsetParent).map(b => ({ t: b.textContent.trim().slice(0, 8) || b.id || b.title, r: b.getBoundingClientRect() }));
          const out = [];
          for (const { t, r } of bs) {
            if (r.left < 0 || r.right > innerWidth + 1) out.push('옆으로 넘침 ' + t);
            if (r.top < 0 || r.bottom > innerHeight + 1) out.push('아래로 넘침 ' + t);
            if (r.width < 24 || r.height < 24) out.push('작음 ' + t);
          }
          for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
            const a = bs[i].r, b = bs[j].r, dx = Math.max(a.left - b.right, b.left - a.right), dy = Math.max(a.top - b.bottom, b.top - a.bottom);
            if (Math.max(dx, dy) < 6.5) out.push(`틈 ${Math.max(dx, dy).toFixed(1)} ${bs[i].t}|${bs[j].t}`);
          }
          for (const e of top.querySelectorAll('*')) if (e.offsetParent && [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) {
            if (parseFloat(getComputedStyle(e).fontSize) < 12) out.push('작은 글자 ' + e.textContent);
            if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline' && !e.closest('.talk')) out.push('글자 넘침 ' + e.textContent.slice(0, 20));
          }
          const body = top.querySelector('.body');
          return { out, scroll: body ? body.scrollHeight - body.clientHeight : 0 };
        });
        for (const o of r.out) if (!(scrollOk && /아래로 넘침/.test(o))) bad.push(`${w}x${h} ${name}: ${o}`);
        if (r.scroll > 1) bad.push(`${w}x${h} ${name}: 스크롤 ${r.scroll}px`);
      };
      await check('start'); await shot('1start');
      await page.click('#overlay-start-btn'); await page.waitForTimeout(1700);
      await check('board'); await shot('2board');
      await page.keyboard.down('Control'); await page.waitForTimeout(80); await shot('2keys'); await page.keyboard.up('Control');
      const hit = await page.evaluate(() => { const a = document.querySelector('.stats').getBoundingClientRect(); return [...document.querySelectorAll('#dock button, .icon-btn')].some(b => { const r = b.getBoundingClientRect(); return r.right > a.left && r.left < a.right && r.bottom > a.top && r.top < a.bottom; }); });
      if (hit) bad.push(`${w}x${h} 판 정보가 단추와 겹침`);
      await page.click('#btn-new'); await check('new'); await shot('3new'); await page.fill('#panel .number input', '11982'); await page.keyboard.press('Enter'); await check('new-error'); await shot('3newerr'); await page.keyboard.press('Escape');
      await page.click('#btn-settings'); await check('settings'); await shot('4settings');
      await page.click('.pairs button:nth-child(2)'); await check('stats', true); await shot('4stats'); await page.keyboard.press('Escape');
      await page.click('[data-row=look]'); await check('look', true); await shot('5look');
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      await page.keyboard.press('F1'); await check('toc', true); await shot('6toc');
      await page.click('.toc button');
      let p = 0;
      for (; p < 40 && await page.$('[data-next]'); p++) { await check(`help${p}`); await shot(`7help${String(p).padStart(2, '0')}`); await page.click('[data-next]'); }
      // 뒤로 가도 같은 수의 장면을 지나 차례로 온다
      await page.click('.toc button:last-child');
      let q = 1;
      while (await page.$('[data-prev]')) { await page.click('[data-prev]'); q++; if (q > 50) break; }
      if (q - 1 > p || q - 1 < 9) bad.push(`${w}x${h} 도움말: 앞으로 ${p}, 뒤로 ${q - 1}`);
      await page.close();
    }
  }));
  await browser.close();
  console.log([...new Set(bad)].join('\n') || '문제 없음');
})();
