#!/usr/bin/env node
// pack-release.cjs - index.html, css, 묶은 JS, 그림, 소리, 글꼴을 파일 하나로 합친다.
//
// 사용법: node tools/pack-release.cjs <묶은 JS> <출력 파일> [--ascii]
//   --ascii: 결과를 영문으로 찍는다(build.bat 용. CP949 콘솔에서 한글이 깨지지 않게).
//
// 빠진 것이 있으면 반드시 실패한다: 소스가 부르는 에셋이 표에 없거나, 결과에 바깥 파일을 부르는 곳이
// 남아 있으면 종료 코드 1 로 끝나고 파일을 남기지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const [jsPath, outPath] = process.argv.slice(2).filter(a => a !== '--ascii');
const ASCII = process.argv.includes('--ascii');
const MIME = { '.png': 'image/png', '.webp': 'image/webp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };

const fail = (msg) => { console.error(`pack-release: ${msg}`); process.exit(1); };
if (!jsPath || !outPath) fail('usage: node tools/pack-release.cjs <bundle.js> <out.html> [--ascii]');

/** 저장소 안의 파일 → data URI */
function dataUri(rel) {
  const file = path.join(ROOT, rel), mime = MIME[path.extname(rel).toLowerCase()];
  if (!mime) fail(`unknown file type: ${rel}`);
  if (!fs.existsSync(file)) fail(`missing file: ${rel}`);
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}
/** 꼭 한 번 바꾼다. 찾지 못하면 실패다(조용히 빠뜨리지 않는다). */
function replaceOnce(text, re, make, what) {
  if (!re.test(text)) fail(`${what} not found in index.html`);
  return text.replace(re, make);          // 함수로 바꾸면 $ 가 특별한 뜻을 갖지 않는다
}
const inlineJs = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

// ── 그림과 소리 → 경로로 찾는 표 ─────────────────────────────────────────────
const assets = {};
for (const dir of ['asset/img', 'asset/snd']) {
  for (const f of fs.readdirSync(path.join(ROOT, dir)).sort()) if (MIME[path.extname(f)]) assets[`${dir}/${f}`] = dataUri(`${dir}/${f}`);
}

// ── 합치기 ───────────────────────────────────────────────────────────────────
const css = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8')
  .replace(/url\(\.\.\/([^)]+)\)/g, (_m, rel) => `url(${dataUri(rel)})`);
const js = fs.readFileSync(jsPath, 'utf8').replace(/^\/\/# sourceMappingURL=.*$/gm, '');
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
html = replaceOnce(html, /<link rel="icon" href="([^"]+)">/, (_m, rel) => `<link rel="icon" href="${dataUri(rel)}">`, 'icon link');
html = replaceOnce(html, /(<div id="splash"><img src=")([^"]+)/, (_m, head, rel) => head + dataUri(rel), 'start logo');
html = replaceOnce(html, /(<image href=")([^"]+)/g, (_m, head, rel) => head + dataUri(rel), 'button icons');
html = replaceOnce(html, /<link rel="stylesheet" href="css\/style\.css">/, () => `<style>\n${css}</style>`, 'stylesheet link');
html = replaceOnce(html, /<script type="module" src="dist\/main\.js"><\/script>/,
  () => `<script>globalThis.FREECELL_ASSETS=${JSON.stringify(assets)};</script>\n<script>\n${inlineJs(js)}</script>`, 'main script');

// 글꼴의 라이선스(OFL 1.1 의 2조): 글꼴을 담은 것마다 전문을 함께 넣는다.
const licence = fs.readFileSync(path.join(ROOT, 'asset/font/OFL.txt'), 'utf8').trim();
if (/--!?>/.test(licence)) fail('OFL.txt contains a comment terminator');
html = `${html.trimEnd()}\n<!--\n${licence}\n-->\n`;

// ── 스스로 확인 ──────────────────────────────────────────────────────────────
// 1) 바깥 파일을 부르는 곳. #으로 시작하는 것은 문서 안의 아이콘이다.
const shell = html.replace(/<script>[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '');
for (const m of shell.matchAll(/(?:src|href)\s*=\s*["']([^"']*)["']|url\(["']?([^)"']+)/g)) {
  const ref = m[1] ?? m[2];
  if (ref && !ref.startsWith('data:') && !ref.startsWith('#')) fail(`external reference left: ${ref.slice(0, 80)}`);
}
// 2) 코드에 적힌 에셋의 경로가 모두 표에 있는가. 이름을 이어 붙이는 것(`...${}`)은 e2e 가 화면에서 확인한다.
for (const m of js.matchAll(/["'`](asset\/[\w./-]+\.\w+)["'`]/g)) if (!assets[m[1]]) fail(`asset used but not packed: ${m[1]}`);
if (!html.includes('SIL OPEN FONT LICENSE')) fail('font licence missing');

fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
fs.writeFileSync(outPath, html);
const n = (ext) => Object.keys(assets).filter(k => k.endsWith(ext)).length;
const mb = (fs.statSync(outPath).size / 1024 / 1024).toFixed(2), images = n('.webp') + n('.png'), sounds = n('.wav') + n('.mp3');
console.log(ASCII ? `      ${mb} MB (images ${images}, sounds ${sounds}, fonts 2)` : `      ${mb} MB (그림 ${images}장, 소리 ${sounds}개, 글꼴 2벌)`);
