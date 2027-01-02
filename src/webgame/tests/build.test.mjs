// 배포본 만들기 (tools/pack-release.cjs): 작은 JS 를 넣어 실제로 합쳐 본다.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after } from 'node:test';
import { suite, test, assert, assertEqual } from './helpers.mjs';

suite('배포본: 단일 HTML 조립');

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'freecell-pack-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** js 를 배포본으로 합친다. { ok, html, err } */
function pack(js) {
  const src = join(dir, 'game.js'), out = join(dir, 'index.html');
  rmSync(out, { force: true });
  writeFileSync(src, js);
  const r = spawnSync(process.execPath, [join(root, 'tools/pack-release.cjs'), src, out], { encoding: 'utf8' });
  return { ok: r.status === 0, html: existsSync(out) ? readFileSync(out, 'utf8') : null, err: r.stderr };
}

test('CSS·JS·그림·소리·글꼴·파비콘을 넣고 외부 참조를 남기지 않는다', () => {
  const { ok, html, err } = pack('(() => { run(); })();');
  assert(ok, err);
  assert(html.includes('(() => { run(); })();'), 'JS 인라인');
  assert(!/<link rel="stylesheet"/.test(html) && html.includes('<style>'), 'CSS 인라인');
  assert(!html.includes('type="module"'), '모듈 스크립트가 아님 (IIFE)');
  assert(html.includes('<link rel="icon" href="data:image/png;base64,'), '파비콘 내장');
  assert(!/url\((?!["']?data:)/.test(html.slice(html.indexOf('<style>'), html.indexOf('</style>'))), 'CSS 의 그림과 글꼴도 내장');
  const icons = [...html.matchAll(/<image href="([^"]+)"/g)].map(m => m[1]);
  assert(icons.length === 10 && icons.every(u => u.startsWith('data:image/webp;base64,')), '단추의 그림 내장');
  const table = JSON.parse(html.match(/FREECELL_ASSETS=(\{.*?\});<\/script>/)[1]);
  const files = ['img', 'snd'].flatMap(d => readdirSync(join(root, 'asset', d)).map(f => `asset/${d}/${f}`)).sort();
  assertEqual(JSON.stringify(Object.keys(table).sort()), JSON.stringify(files), '에셋의 표');
  assert(html.indexOf('FREECELL_ASSETS=') < html.indexOf('run()'), '에셋의 표가 게임 코드보다 먼저');
  assert(html.includes('SIL OPEN FONT LICENSE'), '글꼴의 라이선스');
});

test('코드 안의 $& $1 $$ 같은 문자열을 그대로 보존한다', () => {
  const code = 'const s = "$& $1 $$ $\'";';
  assert(pack(code).html.includes(code));
});

test('코드에 </script 가 들어 있어도 HTML 이 깨지지 않는다', () => {
  const { html } = pack('const s = "</script><b>";');
  assert(html.includes('"<\\/script><b>"'), '이스케이프');
});

test('코드가 부르는 에셋이 없으면 실패하고 파일을 남기지 않는다', () => {
  const { ok, html, err } = pack('load("asset/img/no_such.webp")');
  assert(!ok && html === null);
  assert(err.includes('no_such.webp'), err);
});

test('img/icon.png: index.html 이 가리키는 파비콘 파일이 있고 정사각형 PNG 이다', () => {
  const buf = readFileSync(new URL('../img/icon.png', import.meta.url));
  assertEqual(buf.subarray(1, 4).toString('latin1'), 'PNG');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assertEqual(w, h, '정사각형');
  assert(w >= 64, `너무 작음: ${w}`);
  assert(buf.length < 20000, `너무 큼: ${buf.length} bytes`);
});
