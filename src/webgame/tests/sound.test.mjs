// 사운드 (SoundManager: Web Audio 초기화 / 재생)
import { SoundManager } from '../dist/sound.js';
import { suite, test, assert, assertEqual } from './helpers.mjs';

// 소리 파일은 읽히기만 하면 된다: 푸는 것은 가짜 AudioContext 가 한다.
globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) });
/** 소리를 다 읽을 때까지 */
const ready = () => new Promise(r => setTimeout(r, 20));

suite('SoundManager - 초기화 / suspended 컨텍스트 재개');

/**
 * 가짜 AudioContext 설치.
 * @param state  생성 직후 상태 ('running' | 'suspended')
 * @param resume resume() 동작: 'ok' | 'reject' | 'pending'(끝나지 않음)
 * @returns 생성된 컨텍스트 목록 (각 컨텍스트에 resumeCalls, started 기록)
 */
function installFakeAudio(state = 'running', resume = 'ok') {
  const created = [];
  globalThis.AudioContext = class {
    constructor() {
      this.state = state;
      this.sampleRate = 8000;
      this.destination = {};
      this.resumeCalls = 0;
      this.started = 0;
      created.push(this);
    }
    resume() {
      this.resumeCalls++;
      if (resume === 'reject') return Promise.reject(new Error('not allowed'));
      if (resume === 'pending') return new Promise(() => {});
      this.state = 'running';
      return Promise.resolve();
    }
    suspend() { this.state = 'suspended'; return Promise.resolve(); }
    decodeAudioData() { return Promise.resolve({ duration: 1 }); }
    createBufferSource() {
      return { playbackRate: {}, connect: () => ({ connect() {} }), start: () => { this.started++; }, stop: () => { this.stopped = (this.stopped ?? 0) + 1; } };
    }
    createBuffer(_ch, n) { const d = new Float32Array(n); return this.buffer = { getChannelData: () => d }; }
    createGain() {
      return { gain: { value: 1, setTargetAtTime() {} }, connect: () => ({ connect() {} }) };
    }
  };
  return created;
}

test('init: running 상태로 시작하면 resume 을 호출하지 않는다', async () => {
  const created = installFakeAudio('running');
  const s = new SoundManager();
  s.init(); await ready();
  assertEqual(created.length, 1);
  assertEqual(created[0].resumeCalls, 0);
});

test('init: suspended 상태로 시작하면(iOS Safari) 바로 resume 을 호출한다', async () => {
  const created = installFakeAudio('suspended');
  const s = new SoundManager();
  s.init(); await ready();
  assertEqual(created[0].resumeCalls, 1);
  assertEqual(created[0].state, 'running');
});

test('init: resume 이 거부되어도 초기화는 끝나고 소리를 낼 수 있다', async () => {
  const created = installFakeAudio('suspended', 'reject');
  const s = new SoundManager();
  s.init(); await ready();
  s.play('place1');
  assertEqual(created[0].started, 1);
});

test('init: resume 이 끝나지 않아도 초기화가 멈추지 않는다', async () => {
  const created = installFakeAudio('suspended', 'pending');
  const s = new SoundManager();
  s.init(); await ready();
  s.play('place1');
  assertEqual(created[0].started, 1);
});

test('init: 연달아 여러 번 불러도 AudioContext 는 하나만 만든다', async () => {
  const created = installFakeAudio('running');
  const s = new SoundManager();
  s.init(); s.init(); await ready();
  s.init();
  assertEqual(created.length, 1);
});

test('init: AudioContext 를 만들 수 없어도 오류 없이 넘어가고, 다음 init 에서 다시 시도한다', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    globalThis.AudioContext = class { constructor() { throw new Error('no audio'); } };
    const s = new SoundManager();
    s.init(); await ready();
    s.play('win'); // 초기화 실패 상태에서도 오류 없음
    const created = installFakeAudio('running');
    s.init(); await ready();
    assertEqual(created.length, 1, '재시도');
    s.play('win');
    assertEqual(created[0].started, 1);
  } finally {
    console.warn = warn;
  }
});

test('play: 효과음을 끄면 소리를 내지 않는다', async () => {
  const created = installFakeAudio('running');
  const s = new SoundManager();
  s.init(); await ready();
  s.sfx = false;
  s.play('place1');
  assertEqual(created[0].started, 0);
  s.sfx = true;
  s.play('place1');
  assertEqual(created[0].started, 1);
});

test('play: 백그라운드 복귀 등으로 suspended 가 되면 재생 시 resume 을 호출한다', async () => {
  const created = installFakeAudio('running');
  const s = new SoundManager();
  s.init(); await ready();
  created[0].state = 'suspended';
  s.play('place1');
  assertEqual(created[0].resumeCalls, 1);
});

test('setVisible: 가려지면 멈추고, 돌아오면 잇는다', async () => {
  const created = installFakeAudio('running');
  const s = new SoundManager();
  s.init(); await ready();
  s.setVisible(false);
  assertEqual(created[0].state, 'suspended');
  s.setVisible(true);
  assertEqual(created[0].state, 'running');
});

suite('SoundManager - 타는 소리');

test('burn: 효과음을 켰을 때만 나고, 소리는 찢어지지 않으며, 건너뛰면 한 번만 끊는다', async () => {
  const created = installFakeAudio('running');
  const s = new SoundManager();
  s.burn();                                                     // 소리를 켜기 전에 불러도 괜찮다
  s.init(); await ready();
  s.sfx = false; s.burn();
  assertEqual(created[0].started, 0);
  s.sfx = true; s.burn();
  assertEqual(created[0].started, 1);
  const d = created[0].buffer.getChannelData(0);
  const peak = d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert(peak > 0.05 && peak <= 1, `가장 큰 값 ${peak}`);
  assert(Math.abs(d[0]) < 0.01 && Math.abs(d.at(-1)) < 0.01, '처음과 끝이 조용해 툭 소리가 나지 않는다');
  s.stopBurn(); s.stopBurn();
  assertEqual(created[0].stopped, 1);
});
