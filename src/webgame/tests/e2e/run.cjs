// 배포본(release/index.html)을 진짜 브라우저에서 둔다: 솔버의 풀이를 마우스로 끝까지, 전화기의 손가락, 글쇠, 설정, 이어하기, 포기.
// 실행: ./build.sh && node tests/e2e/run.cjs   (playwright 가 있어야 한다)
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const fileUrl = (...p) => pathToFileURL(path.resolve(__dirname, ...p)).href;      // 윈도우의 C:\ 도 맞게 적는다
const URL_ = fileUrl('../../../../release/index.html');
const SHOTS = process.argv[2];

(async () => {
  const at = f => import(fileUrl('../../dist', f));
  const [{ calcLayout, columnYs }, { FreecellGame }, { solve, layoutFromGameNumber }, { DeckIndex: D }] =
    await Promise.all(['layout.js', 'freecell.js', 'solver.js', 'deck.js'].map(at));
  const browser = await chromium.launch();

  /** 화면 하나. 게임과 같은 배치 함수로 카드의 자리를 구하고, 같은 판을 규칙 코드로 나란히 둔다(그림자 판). */
  async function open(opts) {
    const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = [];
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(String(e)));
    page.on('request', r => { if (/^(https?|file):/.test(r.url()) && r.url() !== URL_) errors.push('바깥 요청 ' + r.url()); });
    // 그린 횟수를 센다
    await page.addInitScript(() => { const raf = requestAnimationFrame; window.__frames = 0; window.__still = () => new Promise(ok => { const n = window.__frames; raf(() => raf(() => raf(() => ok(n === window.__frames)))); }); window.requestAnimationFrame = f => raf(t => { window.__frames++; f(t); }); });
    await page.goto(URL_);
    await page.click('#splash'); await page.waitForSelector('#splash', { state: 'detached' });     // 시작 로고를 눌러 넘긴다(logo.cjs 가 따로 본다)
    await page.waitForFunction(() => document.querySelector('#bg').style.backgroundImage);
    const g = { page, ctx, errors, shadow: new FreecellGame() };
    g.moves = async () => Number(await page.textContent('#moves-value'));
    // 그리기가 멎을 때까지. 시간으로 재면 컴퓨터가 바쁠 때 한 프레임이 늦은 것을 멎은 것으로 잘못 본다: 화면이 세 번 갱신되는 동안 그리지 않아야 멎은 것이다.
    g.settle = async () => {
      for (let i = 0; i < 150; i++) if (await page.evaluate(() => window.__still())) return;
      throw new Error('그리기가 멎지 않는다');
    };
    g.adopt = async () => { g.shadow.deal(Number((await page.textContent('#game-info')).match(/#(\d+)/)[1])); await g.settle(); };
    g.at = async (deck, fromTop = 0) => {                   // 덱의 위에서 fromTop 번째 카드를 잡을 자리
      const box = await page.locator('#game-canvas').boundingBox(), L = calcLayout(box.width, box.height);
      const n = g.shadow.getDeck(deck).size(), col = deck % 4;
      const x = deck >= D.Tableau1 ? L.tabX[deck - D.Tableau1] : deck >= D.Free1 ? L.freeX[col] : L.foundX[col];
      const y = deck >= D.Tableau1 ? (n ? columnYs(n, L)[n - 1 - fromTop] : L.tableauY) + 5 : (deck >= D.Free1 ? L.freeY : L.foundY)[col] + L.cardH * 0.4;
      return [box.x + x + L.cardW * 0.6, box.y + y];
    };
    /** 화면을 둘 수 있게 하고 number 번 판을 연다 */
    g.start = async number => { await page.fill('#start-overlay .number input', String(number)); await page.keyboard.press('Enter'); await g.adopt(); };
    return g;
  }
  const done = async (g, name) => { assert.deepEqual(g.errors, [], name); await g.ctx.close(); console.log('통과: ' + name); };

  // ── 1. 마우스로 끝까지 두어 이긴다 ─────────────────────────────────────
  async function playToWin(viewport, number, shots) {
    const g = await open({ viewport }), { page, shadow } = g;
    await g.start(number);
    assert.equal(shadow.gameNumber, number);
    const r = solve(layoutFromGameNumber(number), { maxNodes: 200000 });
    assert.equal(r.status, 'solved');
    // 첫 서른 수는 이펙트를 켜고, 그 뒤는 끄고 빠르게, 마지막은 다시 켜고 둔다.
    const toggleFx = async () => { await page.click('#btn-settings'); await page.click('.toggle:has-text("이펙트")'); await page.keyboard.press('Escape'); };
    let n = 0, auto = false;
    for (const m of r.moves) {
      if (n === 30 || n === 60) await toggleFx();
      const [x, y] = await g.at(m.from, m.count - 1), [tx, ty] = await g.at(m.to);
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + tx) / 2, (y + ty) / 2); await page.mouse.move(tx, ty);
      if (shots && n === 20) await page.screenshot({ path: path.join(SHOTS, 'drag.png') });
      await page.mouse.up();
      assert.ok(shadow.moveCard(m.from, m.to, m.count)); n++;
      if (shots && n === 21) { await page.waitForTimeout(110); await page.screenshot({ path: path.join(SHOTS, 'land.png') }); }
      // 남은 카드를 모두 올릴 수 있게 되면 게임이 스스로 끝까지 올린다
      if (shadow.canAutoComplete()) { auto = shadow.state !== 'win'; break; }
      await g.settle();
      assert.equal(await g.moves(), shadow.moveCount, `수 ${n}: ${m.from}→${m.to} ${m.count}장`);
    }
    while (shadow.autoMoveOne() !== null);
    assert.equal(shadow.state, 'win');
    if (shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(SHOTS, 'auto.png') }); }
    await page.waitForFunction(m => Number(document.getElementById('moves-value').textContent) === m, shadow.moveCount);
    if (shots) { await page.waitForTimeout(1900); await page.screenshot({ path: path.join(SHOTS, 'win1.png') }); await page.waitForTimeout(1500); await page.screenshot({ path: path.join(SHOTS, 'win2.png') }); }
    await page.waitForSelector('.result', { timeout: 20000 });
    if (shots) await page.screenshot({ path: path.join(SHOTS, 'win3.png') });
    const text = await page.textContent('.result');
    assert.match(text, /모두 올렸어요/); assert.ok(text.includes(`#${number}`) && text.includes(`${shadow.moveCount}회`), text);
    const all = Object.values(await page.evaluate(() => JSON.parse(localStorage['freecell.stats']).levels)), one = all.find(l => l.played);
    assert.deepEqual([all.reduce((a, l) => a + l.played, 0), one.won, one.bestMoves], [1, 1, shadow.moveCount], '이긴 판이 통계에 한 번 들어간다');
    await page.reload(); await page.waitForTimeout(400);
    assert.equal(await page.isVisible('#overlay-continue-btn'), false, '이긴 판은 이어하기에 남지 않는다');
    await done(g, `${viewport.width}x${viewport.height} #${number}: 마우스로 ${n}수를 두어 이김${auto ? ' (나머지는 저절로 올라감)' : ''}`);
  }

  // ── 2. 전화기: 손가락으로 끌기, 두 번 누르기, 이어하기 ─────────────────
  async function phone() {
    const { defaultBrowserType: _, ...dev } = devices['Pixel 7'];
    const g = await open(dev), { page, shadow } = g, cdp = await g.ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const drag = async (from, to, k = 0) => {
      const [x, y] = await g.at(from, k), [tx, ty] = await g.at(to);
      await touch('touchStart', x, y); await touch('touchMove', (x + tx) / 2, (y + ty) / 2); await touch('touchMove', tx, ty); await touch('touchEnd'); await g.settle();
    };
    await g.start(1);
    // 풀이의 처음 열두 수를 손가락으로
    for (const m of solve(layoutFromGameNumber(1), { maxNodes: 200000 }).moves.slice(0, 12)) {
      await drag(m.from, m.to, m.count - 1);
      assert.ok(shadow.moveCard(m.from, m.to, m.count)); assert.equal(await g.moves(), shadow.moveCount);
    }
    // 두 번 누르기: 올릴 수 있는 카드가 하나씩 올라간다
    const up = [...Array(12)].map((_, i) => i + 4).find(d => shadow.isAutoMovable(d));
    if (up !== undefined) {
      const p = await g.at(up);
      for (let i = 0; i < 2; i++) { await touch('touchStart', ...p); await touch('touchEnd'); await page.waitForTimeout(60); }
      assert.notEqual(shadow.autoMoveToFoundation(up), null); await g.settle(); assert.equal(await g.moves(), shadow.moveCount, '두 번 누르기');
    }
    // 엉뚱한 곳에 놓으면 돌아가고 수가 늘지 않는다
    const tab = [8, 9, 10, 11, 12, 13, 14, 15].find(d => shadow.getDeck(d).top()), [x, y] = await g.at(tab), before = await g.moves();
    await touch('touchStart', x, y); await touch('touchMove', 200, 600); await touch('touchMove', 200, 660); await touch('touchEnd'); await g.settle();
    assert.equal(await g.moves(), before);
    // 가만히 있으면 그리지 않는다
    const f0 = await page.evaluate(() => window.__frames); await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => window.__frames) - f0, 0, '쉬는 동안의 프레임');
    // 닫았다 열어 이어하기
    await page.reload();
    await page.waitForSelector('#overlay-continue-btn:visible'); await page.tap('#overlay-continue-btn'); await page.waitForTimeout(300);
    assert.equal(await g.moves(), before, '이어하기'); assert.match(await page.textContent('#game-info'), /^#1 /);
    await done(g, `전화기: 끌기 12수${up === undefined ? '' : ', 두 번 누르기'}, 쉬는 동안 0프레임, 이어하기`);
  }

  // ── 3. 여러 장 옮기기: 되는 만큼만, 모자라면 알려 준다 ─────────────────
  async function manyCards() {
    const g = await open({ viewport: { width: 1000, height: 760 } }), { page, shadow } = g;
    await g.start(1);
    // 풀이를 따라가며, 세 장 넘게 이어진 뭉치를 "규칙에는 맞지만 빈 자리가 모자란" 곳으로 끌 수 있는 판을 만든다
    const card = (figure, number) => ({ figure, number, isOpen: true }), decks = Array.from({ length: 16 }, () => ({ cards: [] }));
    const put = (d, ...c) => decks[d].cards.push(...c), C = 1, S = 4, H = 3, I = 2;     // Figure 의 값(클로버 1, 다이아 2, 하트 3, 스페이드 4)
    put(4, card(C, 13)); put(5, card(I, 13)); put(6, card(H, 13));                       // 프리셀 세 칸이 찼다: 두 장까지
    put(8, card(S, 8), card(H, 7), card(C, 6)); put(9, card(H, 9));
    const used = new Set(decks.flatMap(d => d.cards).map(c => `${c.figure},${c.number}`)), rest = [];
    for (let n = 1; n <= 13; n++) for (const f of [C, I, H, S]) if (!used.has(`${f},${n}`)) rest.push(card(f, n));
    rest.forEach((c, i) => put(10 + i % 6, c));
    await page.evaluate(snap => new Promise((ok, no) => {
      const r = indexedDB.open('freecell-db', 1);
      r.onsuccess = () => { const t = r.result.transaction('saves', 'readwrite'); t.objectStore('saves').put(snap, 'autosave'); t.oncomplete = ok; t.onerror = no; };
    }), { version: 1, savedAt: Date.now(), gameState: 'pause', moveCount: 0, elapsed: 5, decks, history: [], gameNumber: 0 });
    // 떠날 때의 자동저장이 덮어쓰지 않도록, 저장을 막고 새로 연다
    await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new Error('blocked'); }; }).catch(() => {});
    await page.reload(); g.errors.length = 0;
    await page.click('#overlay-continue-btn'); await page.waitForTimeout(300);
    assert.equal(await page.textContent('#game-info'), '-', '번호가 없는 판'); assert.equal(await page.isDisabled('#btn-restart'), true, '처음 배열을 모르면 다시 하기가 꺼진다');
    decks.forEach((d, i) => { const k = shadow.getDeck(i); k.removeTopRaw(k.size()); d.cards.forEach(c => k.pushMany([{ ...c }])); });
    const pull = async (from, to, k) => { const [x, y] = await g.at(from, k), [tx, ty] = await g.at(to); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(tx, ty, { steps: 3 }); await page.mouse.up(); };
    await pull(8, 9, 2);
    assert.equal(await g.moves(), 0, '세 장은 옮겨지지 않는다');
    assert.match(await page.textContent('#toast'), /지금은 2장까지 옮길 수 있어요/);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'toomany.png') });
    await g.settle(); await page.keyboard.press('1'); await page.keyboard.press('p'); await page.waitForTimeout(400);   // 한 장을 치우면 한 장씩만
    assert.equal(await g.moves(), 1, '글쇠로 프리셀에');
    await page.keyboard.press('z'); await page.waitForTimeout(400);
    assert.equal(await page.isDisabled('#btn-undo'), true, '되돌리기');        // 이동 횟수는 되돌려도 줄지 않는다
    await done(g, '여러 장 옮기기: 모자라면 알려 주고 옮기지 않음');
  }

  // ── 4. 꾸미기가 바로 바뀌고 남는다. 포기한 판은 되살아나지 않는다 ───────
  async function settings() {
    const g = await open({ viewport: { width: 900, height: 700 } }), { page, shadow } = g;
    await g.start(5);
    const pixels = () => page.evaluate(() => { const c = document.getElementById('game-canvas'); return c.toDataURL().length + ':' + c.toDataURL().slice(2000, 2400); });
    let last = await pixels(); const bgOf = () => page.evaluate(() => document.getElementById('bg').style.backgroundImage), bg0 = await bgOf();
    await page.click('#btn-settings'); await page.click('[data-row=look]');
    for (const pick of ['front:art', 'front:big', 'front:classic']) {
      await page.click(`[data-pick="${pick}"]`); await page.waitForTimeout(250); await g.settle();
      const now = await pixels(); assert.notEqual(now, last, `${pick} 이 판에 바로 보인다`); last = now;
      if (SHOTS) { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.screenshot({ path: path.join(SHOTS, `${pick.slice(6)}.png`) }); await page.click('#btn-settings'); await page.click('[data-row=look]'); }
    }
    await page.click('[data-pick="bg:blue"]');
    assert.notEqual(await bgOf(), bg0);
    await page.keyboard.press('Escape');
    assert.match(await page.textContent('[data-row=look]'), /파란 펠트 · 클래식/);
    await page.click('.toggle:has-text("효과음")'); await page.click('.toggle:has-text("음악")'); await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.reload(); await page.click('#splash'); await page.waitForSelector('#splash', { state: 'detached' });
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage['freecell.settings'])),
      { bg: 'blue', front: 'classic', sfx: false, music: true, vibrate: true, fx: true, logo: true });
    // 시작 화면의 글쇠: 숫자를 누르면 번호 칸에 적히고, Enter 로 시작한다
    await page.keyboard.press('1'); await page.keyboard.press('1'); await page.keyboard.type('982'); await page.keyboard.press('Enter');
    assert.match(await page.textContent('#start-overlay .error'), /풀 수 없는/); await page.keyboard.type('77'); await page.keyboard.press('Enter');
    await g.adopt(); assert.equal(shadow.gameNumber, 77);
    // 창이 떠 있는 동안 판의 글쇠가 먹지 않는다
    await page.keyboard.press('F1'); await page.keyboard.press('1'); await page.keyboard.press('u'); await page.keyboard.press('F1');
    assert.equal(await g.moves(), 0); await page.keyboard.press('1'); await page.keyboard.press('u'); assert.equal(await g.moves(), 1);
    await page.waitForTimeout(300); await page.keyboard.press('z'); assert.equal(await page.isDisabled('#btn-undo'), true);
    // N 을 눌러 숫자를 적고 Enter: 새 판. 번호 칸의 글자가 판의 글쇠로 새지 않는다
    await page.keyboard.press('n'); await page.keyboard.type('123'); await page.keyboard.press('Enter'); await g.adopt();
    assert.equal(shadow.gameNumber, 123); assert.equal(await g.moves(), 0);
    // 포기: 연출 도중에 글쇠를 눌러도 되살아나지 않고, 다시 열면 이어하기가 없다
    await page.click('#btn-settings'); await page.click('text=이 판 포기'); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'giveup.png') });
    await page.click('#panel .btn.stop'); await page.waitForTimeout(700); if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'burn.png') });
    // 글쇠를 누르면 건너뛰어 바로 결과다. 이어지는 글쇠는 결과 창에 막힌다
    await page.keyboard.press(' '); assert.equal(await page.isVisible('.result'), true, '건너뛰기');
    for (const k of ['1', 'n', 'z']) await page.keyboard.press(k);
    assert.equal(await page.isVisible('.result'), true);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'lose.png') });
    await page.waitForTimeout(900); await page.reload(); await page.waitForTimeout(500);
    assert.equal(await page.isVisible('#overlay-continue-btn'), false);
    await done(g, '꾸미기와 저장, 번호 칸, 창과 글쇠, 포기');
  }

  // ── 5. 올리기: 한 장씩, 도중에 새 게임을 해도 섞이지 않는다 ─────────────
  async function auto() {
    const g = await open({ viewport: { width: 1100, height: 800 } }), { page, shadow } = g, probe = new FreecellGame();
    let number = 1;
    for (; number < 3000; number++) { probe.deal(number); let n = 0; while (probe.autoMoveOne() !== null) n++; if (n >= 3) break; }
    await g.start(number);
    await page.click('#btn-auto-complete');
    // 도는 중의 카드는 잡히지 않는다
    await page.mouse.move(...await g.at(8)); await page.mouse.down(); assert.equal(await page.evaluate(() => document.getElementById('game-canvas').classList.contains('dragging')), false); await page.mouse.up();
    while (shadow.autoMoveOne() !== null);
    await page.waitForFunction(n => Number(document.getElementById('moves-value').textContent) === n, shadow.moveCount);
    await g.settle(); await page.waitForTimeout(200); assert.equal(await page.isDisabled('#btn-auto-complete'), true);
    // 되돌리기로 처음까지, 다시 하기
    while (shadow.canUndo) { shadow.undo(); await page.keyboard.press('z'); }
    assert.equal(await page.isDisabled('#btn-undo'), true);
    const name = await page.textContent('#game-info');
    await page.keyboard.press('1'); await page.keyboard.press('u'); await page.click('#btn-restart'); await page.click('#panel .btn.stop');
    await page.waitForFunction(() => document.getElementById('moves-value').textContent === '0', null, { timeout: 15000 });
    assert.equal(await page.textContent('#game-info'), name, '같은 배열');
    await g.settle(); await page.click('#btn-auto-complete'); await page.keyboard.press('n'); await page.click('#panel .btn.stop'); await g.settle();
    assert.equal(await g.moves(), 0);
    await done(g, `올리기(#${number}), 되돌리기, 다시 하기`);
  }

  // ── 6. 타일이 정말 읽히고, 음악의 이음매가 들리지 않는다 ───────────────
  async function media() {
    const g = await open({ viewport: { width: 900, height: 700 } }), { MUSIC_LOOP } = await at('sound.js');
    const r = await g.page.evaluate(async ({ start, length }) => {
      const size = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i.naturalWidth); i.onerror = no; i.src = src; });
      const url = css => css.match(/url\("([^"]+)"\)/)[1];
      const tiles = [await size(url(getComputedStyle(document.getElementById('bg')).backgroundImage)), await size(url(getComputedStyle(document.getElementById('app'), '::before').backgroundImage))];
      const uri = FREECELL_ASSETS['asset/snd/onecard_music_table.mp3'], bytes = Uint8Array.from(atob(uri.slice(uri.indexOf(',') + 1)), c => c.charCodeAt(0));
      const RATE = 44100, buf = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes.buffer), d = buf.getChannelData(0);
      // 이음매의 앞뒤 0.1초가 한 바퀴 떨어진 자리와 같은 소리인가. 다르면 그만큼이 튀는 소리다.
      const a = Math.round(start * RATE), n = Math.round(length * RATE); let diff = 0, all = 0;
      for (let i = a - 4410; i < a + 4410; i++) { diff += (d[i] - d[i + n]) ** 2; all += d[i] ** 2; }
      return { tiles, seam: Math.sqrt(diff / all), room: buf.duration - start - length, loud: Math.sqrt(all / 8820) };
    }, MUSIC_LOOP);
    assert.deepEqual(r.tiles, [128, 128]);
    assert.ok(r.loud > 0.001 && r.seam < 0.1 && r.room > 0.1, `음악의 이음매 ${JSON.stringify(r)}`);
    await done(g, `배경 타일과 음악의 이음매 (차이 ${(r.seam * 100).toFixed(1)}%)`);
  }

  const all = await Promise.allSettled([playToWin({ width: 1280, height: 800 }, 1, SHOTS), playToWin({ width: 800, height: 380 }, 617), phone(), manyCards(), settings(), auto(), media()]);
  await browser.close();
  for (const r of all) if (r.status === 'rejected') { console.error('실패:', r.reason); process.exitCode = 1; }
})();
