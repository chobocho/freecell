'use strict';
/**
 * 안드로이드 앱 만들기: 웹 게임 최신본 만들기 → 앱에 넣기 → 그레이들 빌드 → 결과물을 output/ 으로 모으기.
 * 저장소 뿌리의 build-android.sh / build-android.bat 이 부른다. 윈도우와 리눅스, 맥이 이 파일 하나를 함께 쓴다.
 *
 *   build-android              설치해서 써 보는 디버그 APK
 *   build-android --release    스토어에 올릴 AAB (서명하지 않음. 버전 코드가 1 오른다)
 *   build-android --all        둘 다
 *   build-android --no-web     웹 게임을 새로 만들지 않고, 지금 앱에 든 것으로 빌드
 *   build-android --no-test    웹 게임의 단위 시험을 건너뜀
 *   build-android --no-lint    AAB 를 만들 때 안드로이드 린트를 건너뜀
 *
 * 서명 키와 비밀번호는 다루지 않는다. AAB 의 서명은 만든 다음에 따로 한다.
 */
const { spawnSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), zlib = require('node:zlib');

const WIN = process.platform === 'win32';
const APP = __dirname, ROOT = path.join(APP, '..', '..'), WEB = path.join(APP, '..', 'webgame');
const PAGE = path.join(ROOT, 'release', 'index.html');                                  // 웹 빌드의 결과
const ASSET = path.join(APP, 'app', 'src', 'main', 'assets', 'index.html');             // 앱에 들어가는 자리
const VERSION = path.join(APP, 'app', 'versioninfo.properties');
const BUILT = path.join(APP, 'app', 'build', 'outputs'), OUT = path.join(ROOT, 'output');
const JDK = { min: 17, max: 21 };                                                       // Gradle 8.13 + AGP 8.10 에서 확인한 범위

const KNOWN = ['--release', '--all', '--no-web', '--no-test', '--no-lint', '--help', '-h'];
const args = process.argv.slice(2), has = f => args.includes(f);
const fail = msg => { console.error(`\n실패: ${msg}`); process.exit(1); };
const step = msg => console.log(`\n== ${msg}`);
const mb = n => `${(n / 1e6).toFixed(2)}MB`;

/** 자식 명령을 돌린다. 출력은 그대로 보인다. 윈도우의 .bat 은 cmd 를 거쳐야 하고, 빈칸이 든 경로는 따옴표가 있어야 한다. */
function run(what, cmd, list, opts) {
  const r = WIN && /\.bat$/.test(cmd)
    ? spawnSync(`"${cmd}" ${list.join(' ')}`, { stdio: 'inherit', shell: true, ...opts })
    : spawnSync(cmd, list, { stdio: 'inherit', ...opts });
  if (r.error) fail(`${what}: ${r.error.message}`);
  if (r.status !== 0) fail(`${what} (종료 코드 ${r.status})`);
}

/** home 에 있는 JDK 의 큰 판 번호. JDK 가 아니면 0. ("1.8.0" 은 1 로 읽혀 걸러진다) */
function jdkVersion(home) {
  const java = path.join(home, 'bin', WIN ? 'java.exe' : 'java'), javac = path.join(home, 'bin', WIN ? 'javac.exe' : 'javac');
  if (!fs.existsSync(java) || !fs.existsSync(javac)) return 0;
  const r = spawnSync(java, ['-version'], { encoding: 'utf8' });
  return Number(/version "(\d+)/.exec(`${r.stderr}${r.stdout}`)?.[1] ?? 0);
}

/** 쓸 수 있는 JDK: JAVA_HOME, 그 다음 안드로이드 스튜디오에 든 것과 흔한 설치 자리 */
function findJdk() {
  const under = (dir, tail = '') => { try { return fs.readdirSync(dir).map(n => path.join(dir, n, tail)); } catch { return []; } };
  const pf = process.env.ProgramFiles ?? 'C:\\Program Files';
  const places = [
    process.env.JAVA_HOME,
    ...(WIN ? [path.join(pf, 'Android', 'Android Studio', 'jbr'), ...under(path.join(pf, 'Java')), ...under(path.join(pf, 'Eclipse Adoptium')), ...under(path.join(pf, 'Microsoft'))]
      : process.platform === 'darwin' ? ['/Applications/Android Studio.app/Contents/jbr/Contents/Home', ...under('/Library/Java/JavaVirtualMachines', 'Contents/Home')]
      : ['/opt/android-studio/jbr', ...under('/usr/lib/jvm')]),
  ].filter(Boolean);
  const seen = [];
  for (const home of places) {
    const v = jdkVersion(home);
    if (v >= JDK.min && v <= JDK.max) return { home, v };
    if (v) seen.push(`${home} (${v})`);
  }
  return fail(`JDK ${JDK.min}~${JDK.max} 이 필요합니다. JAVA_HOME 에 그 자리를 적어 주세요.${seen.length ? ` 찾은 것: ${seen.join(', ')}` : ''}`);
}

/** 안드로이드 SDK: local.properties 가 있으면 그레이들이 그것을 먼저 쓰므로 찾지 않는다. */
function findSdk() {
  if (fs.existsSync(path.join(APP, 'local.properties'))) return null;
  const places = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,
    WIN ? path.join(process.env.LOCALAPPDATA ?? '', 'Android', 'Sdk') : path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk')];
  return places.find(p => p && fs.existsSync(p)) ?? fail('안드로이드 SDK 를 찾지 못했습니다. ANDROID_HOME 에 그 자리를 적어 주세요.');
}

/** ZIP(APK, AAB) 안의 파일 하나를 꺼낸다. 없으면 null. 밖의 도구 없이 결과물을 확인하려고 둔다. */
function unzip(buf, name) {
  let end = buf.length - 22;                                       // 맨 뒤에서 "목차의 끝" 표시를 찾는다
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) return null;
  for (let i = buf.readUInt16LE(end + 10), p = buf.readUInt32LE(end + 16); i > 0; i--) {
    const n = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), note = buf.readUInt16LE(p + 32);
    if (buf.toString('utf8', p + 46, p + 46 + n) === name) {
      const at = buf.readUInt32LE(p + 42), from = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
      const body = buf.subarray(from, from + buf.readUInt32LE(p + 20));
      return buf.readUInt16LE(p + 10) === 0 ? body : zlib.inflateRawSync(body);
    }
    p += 46 + n + extra + note;
  }
  return null;
}

function main() {
  const wrong = args.find(a => !KNOWN.includes(a));
  if (wrong || has('--help') || has('-h')) {
    console.log('build-android [--release | --all] [--no-web] [--no-test] [--no-lint]\n'
      + '  (없음)     디버그 APK\n  --release  스토어용 AAB (서명 전, 버전 코드가 1 오름)\n  --all      둘 다\n'
      + '  --no-web   웹 게임을 새로 만들지 않음\n  --no-test  웹 게임의 단위 시험을 건너뜀\n  --no-lint  AAB 를 만들 때 안드로이드 린트를 건너뜀');
    if (wrong) fail(`모르는 옵션: ${wrong}`);
    return;
  }
  // 오래 걸리는 일을 하기 전에, 없는 것부터 알린다.
  const jdk = findJdk(), sdk = findSdk();
  console.log(`JDK ${jdk.v}: ${jdk.home}\nSDK: ${sdk ?? 'local.properties 에 적힌 것'}`);

  if (has('--no-web')) step('1/4 웹 게임: 앱에 들어 있는 것을 그대로 씀');
  else {
    step('1/4 웹 게임 최신본 만들기');
    const flags = has('--no-test') ? [] : ['--test'];
    if (WIN) run('웹 빌드', path.join(WEB, 'build.bat'), flags, { env: { ...process.env, NO_PAUSE: '1' } });
    else run('웹 빌드', 'bash', [path.join(WEB, 'build.sh'), ...flags]);
    step('2/4 앱에 넣기');
    const same = fs.existsSync(ASSET) && fs.readFileSync(ASSET).equals(fs.readFileSync(PAGE));
    if (!same) { fs.mkdirSync(path.dirname(ASSET), { recursive: true }); fs.copyFileSync(PAGE, ASSET); }
    console.log(`${path.relative(ROOT, ASSET)} (${mb(fs.statSync(ASSET).size)}) ${same ? '이미 최신' : '바꿈'}`);
  }

  // 버전 코드는 작업 이름이 ':app:bundleRelease' 일 때만 오른다(app/build.gradle). 둘 다 만들 때는 한 번에 돌려 판 번호를 맞춘다.
  const kinds = [];
  if (!has('--release') || has('--all')) kinds.push({ task: ':app:assembleDebug', dir: path.join(BUILT, 'apk', 'debug'), ext: '.apk', page: 'assets/index.html' });
  if (has('--release') || has('--all')) kinds.push({ task: ':app:bundleRelease', dir: path.join(BUILT, 'bundle', 'release'), ext: '.aab', page: 'base/assets/index.html' });
  step(`3/4 앱 빌드: ${kinds.map(k => k.task).join(' ')}`);
  for (const k of kinds) fs.rmSync(k.dir, { recursive: true, force: true });           // 지난 빌드의 결과를 새것으로 잘못 가져오지 않게
  const before = fs.readFileSync(VERSION);
  const env = { ...process.env, JAVA_HOME: jdk.home, ...(sdk && { ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk }) };
  // 그레이들은 설정만 읽어도 판 번호를 올린다. 실패하면 되돌려 번호가 헛되이 건너뛰지 않게 한다.
  process.on('exit', code => { if (code) fs.writeFileSync(VERSION, before); });
  const tasks = kinds.map(k => k.task);
  // 린트는 스토어용 빌드에만 붙는다. SDK 와 린트의 판이 어긋나면 멀쩡한 코드도 "must extend android.app.Activity" 로 막힐 때가 있다.
  if (has('--no-lint') && kinds.some(k => k.ext === '.aab')) tasks.push('-x', ':app:lintVitalRelease');
  if (WIN) run('그레이들', path.join(APP, 'gradlew.bat'), tasks, { cwd: APP, env });
  else run('그레이들', 'sh', [path.join(APP, 'gradlew'), ...tasks], { cwd: APP, env });

  step('4/4 결과물 가져오기');
  const page = fs.readFileSync(ASSET), made = [];
  for (const k of kinds) {
    const name = fs.existsSync(k.dir) && fs.readdirSync(k.dir).find(f => f.endsWith(k.ext));
    if (!name) fail(`${k.ext} 가 만들어지지 않았습니다: ${k.dir}`);
    const from = path.join(k.dir, name), inside = unzip(fs.readFileSync(from), k.page);
    if (!inside?.equals(page)) fail(`${name} 안의 게임이 넣은 것과 다릅니다`);
    made.push([from, path.join(OUT, name)]);
  }
  fs.mkdirSync(OUT, { recursive: true });
  for (const [from, to] of made) { fs.copyFileSync(from, to); console.log(`${path.relative(ROOT, to)} (${mb(fs.statSync(to).size)})`); }
  if (kinds.some(k => k.ext === '.aab')) console.log('AAB 는 서명하지 않았습니다. 스토어에 올리기 전에 서명해 주세요.');
  console.log('바뀐 app/versioninfo.properties 와 assets/index.html 은 함께 커밋해 주세요.');
}

main();
