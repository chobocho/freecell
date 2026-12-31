// 브라우저의 뒤로가기를 진짜 ← 단추로 누른다 (Xvfb 와 xdotool 이 있어야 한다. 없으면 건너뛴다).
// 실행: ./build.sh && node tests/e2e/back.cjs [사진 폴더]
const fs = require('fs'), path = require('path'), run = require('./backrig.cjs');
const PAGE = path.join(__dirname, '../../../../release/index.html'), dir = process.argv[2];
run('back e2e', {
  serve(q, r) {
    if (q.url !== '/') { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); fs.createReadStream(PAGE).pipe(r);
  },
  init: () => { if (!localStorage.getItem('freecell.settings')) localStorage.setItem('freecell.settings', '{"sfx":false,"logo":false}'); },
  // 지금 어디인가: 창의 종류, 시작 화면, 판. 누를 수 있는 곳은 보이는 단추 모두다.
  probe: () => {
    const shown = id => !document.getElementById(id).classList.contains('hidden');
    const root = document.getElementById(shown('modal') ? 'panel' : shown('start-overlay') ? 'start-overlay' : 'app');
    const text = root.textContent, toast = document.getElementById('toast');
    const where = !shown('modal') ? (shown('start-overlay') ? 'start' : 'board')
      : text.includes('게임을 종료할까요') ? 'exit' : root.querySelector('.result') ? 'result' : root.querySelector('.toggles') ? 'settings'
      : root.querySelector('.choices') ? 'look' : root.querySelector('.toc') ? 'toc' : root.querySelector('.pager') ? 'page' : 'ask';
    return {
      at: where, toast: toast.hidden ? '' : toast.textContent,
      hits: [...root.querySelectorAll('button:not(:disabled)')].filter(b => b.offsetParent).map(b => {
        const r = b.getBoundingClientRect();
        return { tag: b.dataset.row || (b.id === 'btn-exit' || b.id === 'start-exit' ? 'exit' : b.id === 'btn-settings' || b.id === 'start-settings' ? 'gear' : b.textContent.trim() || b.title), x: r.x + r.width / 2, y: r.y + r.height / 2 };
      }),
    };
  },
}, async t => {
  await t.open(); await t.tap('gear'); t.ok(t.at() === 'settings', '설정이 열린다');
  await t.back(); t.ok(t.at() === 'start', '뒤로가기로 설정이 닫힌다');
  await t.again('exit', '계속하기');
  await t.tap('gear'); await t.tap('look'); await t.back(); t.ok(t.at() === 'settings', '꾸미기에서 설정으로');
  await t.back(); t.ok(t.at() === 'start', '손대지 않고 한 번 더: 설정이 닫힌다');
  await t.back(); t.ok(t.at() === 'exit', '손대지 않고 세 번째: 묻는다');
  await t.leave('종료');

  await t.open(); await t.tap('새 게임'); await t.sleep(1300); t.ok(t.at() === 'board', '판을 시작한다');
  await t.back(); t.ok(t.at() === 'exit', '판에서도 묻는다'); if (dir) await t.shot(path.join(dir, 'exit.png'));
  await t.back(); t.ok(t.at() === 'board', '물음에서 뒤로가기는 계속하기다');
  await t.tap('exit'); t.ok(t.at() === 'exit', '나가기 아이콘도 같은 것을 묻는다'); await t.tap('계속하기'); t.ok(t.at() === 'board', '계속하기');
  // 포기 연출 도중에 물으면, 답할 때까지 결과 창이 물음을 밀어내지 않는다
  await t.tap('gear'); await t.tap('이 판 포기'); await t.tap('포기'); await t.back(); t.ok(t.at() === 'exit', '연출 도중에도 묻는다');
  await t.sleep(5000); t.ok(t.at() === 'exit', '연출이 끝나도 물음이 그대로다'); await t.tap('계속하기'); t.ok(await t.until(() => t.at() === 'result', 2000), '그다음에 결과가 나온다');
  await t.back(); t.ok(t.at() === 'exit', '결과 창에서도 묻는다'); await t.tap('계속하기'); t.ok(t.at() === 'result', '결과로 돌아온다');
  await t.tap('새 게임'); await t.sleep(1200); await t.back(); await t.leave('종료');

  // 나갔다 와도 판이 남아 있다
  await t.open(); await t.tap('새 게임'); await t.sleep(1300); await t.reload();
  await t.tap(/^이어하기/); await t.sleep(300); t.ok(t.at() === 'board', '새로 고친 뒤 이어하기'); await t.back(); t.ok(t.at() === 'exit', '새로 고친 뒤에도 묻는다'); await t.leave('종료');
  await t.open(); await t.tap('gear'); await t.trapped();
  // 앞 페이지가 없으면 알린다
  await t.open('bare'); await t.tap('gear'); await t.back(); await t.back(); await t.tap('종료'); await t.sleep(300);
  t.ok(!t.out() && t.at() === 'start' && t.toast() === '뒤로가기를 한 번 더 누르면 종료됩니다.', '앞 페이지가 없으면 한 번 더 누르라고 알린다'); if (dir) await t.shot(path.join(dir, 'stuck.png'));
});
