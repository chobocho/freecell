// 진짜 브라우저의 ← 단추로 뒤로가기를 시험하는 틀. (타일런·원카드·고스톱·오목·장기가 같은 방식을 쓴다)
// 브라우저는 "사용자가 누르지 않았는데 쌓은 기록"을 건너뛰는데, 여느 도구로는 그 규칙이 걸리지 않는다: history.back() 과
// goBack() 은 스크립트의 것이고, Alt+← 는 글쇠를 누른 것으로 쳐지고, Playwright 의 evaluate() 는 누름의 표시를 함께 보낸다.
// 그래서 Xvfb 의 창을 xdotool 의 마우스로 직접 누르고, 화면의 사정은 페이지가 스스로 서버에 알린다(probe).
'use strict';
const http = require('http'), { spawn, execFileSync } = require('child_process');
const { chromium } = (() => { try { return require('playwright'); } catch (_) { return require('playwright-core'); } })();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const DISPLAY = `:${90 + process.pid % 900}`, env = { ...process.env, DISPLAY };

/**
 * CHROME: 브라우저의 자리(없으면 Playwright 의 것).
 * o.serve(q, r): 게임의 파일을 내준다.  o.init: 페이지보다 먼저 도는 함수(설정).
 * o.probe: 페이지 안에서 도는 함수 → { at: 지금 어디인가, hits: [{ tag, x, y }] 누를 수 있는 곳(CSS 픽셀) }. 아직이면 at 이 없다.
 * play(t): 시험. t.open() 으로 앞 페이지가 있는 새 창을, t.open('bare') 로 없는 창을 연다.
 */
module.exports = async function run(name, o, play) {
  for (const [c, a] of [['Xvfb', ['-help']], ['xdotool', ['version']]]) {
    try { execFileSync(c, a, { stdio: 'ignore' }); } catch (e) { if (e.code === 'ENOENT') { console.log(`- ${name}: ${c} 가 없어 건너뜀`); return; } }
  }
  let pass = 0, fail = 0, now = {}, gx = 0, gy = 0, ctx = null, page = null;
  const x = spawn('Xvfb', [DISPLAY, '-screen', '0', '1000x900x24'], { stdio: 'ignore' });
  process.on('exit', () => x.kill());
  await sleep(800);
  const xdo = (...a) => execFileSync('xdotool', a, { env }).toString().trim();
  const server = http.createServer((q, r) => {
    if (q.url === '/__now') { let s = ''; q.on('data', d => { s += d; }); q.on('end', () => { now = JSON.parse(s); r.end(); }); return; }
    if (q.url === '/before') { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end('<title>before</title><h1>앞 페이지</h1>'); return; }
    void o.serve(q, r);
  }).listen(0, '127.0.0.1');
  await new Promise(ok => server.on('listening', ok));
  const url = `http://127.0.0.1:${server.address().port}/`, browser = await chromium.launch({ headless: false, env, executablePath: process.env.CHROME });
  const tell = `setInterval(() => { let s = {}; try { s = (${o.probe})() || {}; } catch (_) {} fetch('/__now', { method: 'POST', body: JSON.stringify({ hits: [], ...s, path: location.pathname, top: outerHeight - innerHeight }) }).catch(() => {}); }, 70);`;
  const t = {
    ok(c, m) { if (c) pass++; else fail++; console.log(`  ${c ? '✓' : '✗ FAIL:'} ${m}${c ? '' : ` (${now.path} ${now.at})`}`); },
    at: () => now.at, toast: () => now.toast, out: () => now.path === '/before', sleep,
    async until(f, ms = 6000) { for (const t0 = Date.now(); !f() && Date.now() - t0 < ms;) await sleep(50); return f(); },
    async click(X, Y, wait = 450) { xdo('mousemove', String(Math.round(gx + X)), String(Math.round(gy + Y))); await sleep(50); xdo('click', '1'); await sleep(wait); },
    /** 도구막대의 ← 단추. */
    back: () => t.click(22, 62),
    async tap(tag) {
      const hit = () => now.hits.find(h => (tag instanceof RegExp ? tag.test(h.tag) : h.tag === tag));
      if (!await t.until(hit, 3000)) { t.ok(false, `누를 곳이 없음: ${tag} [${now.hits.map(h => h.tag)}]`); return; }
      await t.click(hit().x, hit().y + now.top);
    },
    async ready() { now = { hits: [] }; if (!await t.until(() => now.at && now.hits.length, 15000)) t.ok(false, '게임이 열리지 않음'); await sleep(500); },
    async open(bare = '') {
      if (ctx) await ctx.close();
      ctx = await browser.newContext({ viewport: { width: 800, height: 700 } });
      if (o.init) await ctx.addInitScript(o.init);
      await ctx.addInitScript(tell);
      page = await ctx.newPage();
      page.on('pageerror', e => t.ok(false, `페이지 오류: ${e.message}`));
      const w = xdo('search', '--onlyvisible', '--class', 'chrom').split('\n').pop(), g = xdo('getwindowgeometry', '--shell', w);
      gx = Number(/X=(-?\d+)/.exec(g)[1]); gy = Number(/Y=(-?\d+)/.exec(g)[1]); xdo('windowfocus', w);
      // 앞 페이지가 없는 창: 첫 빈 쪽도 기록의 한 칸이라, 게임이 그 자리를 갈아 치우게 한다.
      if (bare) { now = {}; await page.evaluate(u => location.replace(u), url); } else { await page.goto(url + 'before'); await t.click(300, 500); now = {}; await page.goto(url); }
      await t.ready();
    },
    async reload() { await page.reload(); await t.ready(); },
    /** 물음이 떠 있을 때 닫기를 누르면 앞 페이지다. */
    async leave(tag) { await t.tap(tag); t.ok(await t.until(t.out, 3000), '닫기를 누르면 앞 페이지다'); },
    /** 뒤로 → 계속하기 → 뒤로 … 를 되풀이해도 묻는다. */
    async again(ask, stay, n = 5) { for (let i = 1; i <= n && !t.out(); i++) { await t.back(); t.ok(t.at() === ask, `뒤로 → 계속하기 → 뒤로 … ${i}번째에도 묻는다`); await t.tap(stay); } },
    /** 손대지 않고 뒤로가기만 누르면 갇히지 않는다. */
    async trapped() { let n = 0; while (n < 9 && !t.out()) { await t.back(); n++; } t.ok(t.out() && n > 2, `손대지 않고 뒤로가기만 누르면 갇히지 않고 나간다 (${n}번째)`); },
    shot: p => page.screenshot({ path: p }),
  };
  try { await play(t); } catch (e) { fail++; console.error(e); } finally { await browser.close(); server.close(); server.closeAllConnections(); if (o.done) o.done(); }
  console.log(`${fail ? '✗' : '✓'} ${name}: 통과 ${pass}, 실패 ${fail}`);
  process.exit(fail ? 1 : 0);
};
