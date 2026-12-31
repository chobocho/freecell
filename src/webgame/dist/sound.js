/**
 * sound.ts - 효과음과 배경 음악 (Web Audio). 소리는 gamemaker 의 원카드판·화투판 묶음에서 온다.
 *
 * 브라우저는 사용자가 누르기 전에는 소리를 내지 못하므로 init() 은 누름 안에서 부른다.
 */
import { assetBytes } from './assets.js';
const FILES = {
    place1: 'onecard_play_1', place2: 'onecard_play_2',
    back: 'onecard_draw', shuffle: 'onecard_shuffle', deal: 'onecard_deal',
    error: 'onecard_error', click: 'onecard_click',
    slap: 'hwatu_slap_1', slap2: 'hwatu_slap_2', slam: 'hwatu_slap_3',
    finish: 'onecard_finish', win: 'onecard_win', lose: 'onecard_lose',
};
const MUSIC = 'onecard_music_table';
/**
 * 음악에서 되풀이할 구간(초). 파일은 [곡의 끝 0.3초][곡][곡의 처음 0.3초] 이다(tools/sync-assets.sh).
 * 이렇게 이은 소리는 한 바퀴 길이마다 같으므로, 길이만 꼭 맞으면 어디서 시작해도 이어진다. MP3 의 앞에 붙는
 * 침묵은 브라우저마다 다르지만(대개 0.1초 아래) start 를 0.15초로 두어 그 안에 들지 않는다.
 */
export const MUSIC_LOOP = { start: 0.15, length: 264599 / 22050 };
const MUSIC_VOLUME = 0.32;
export class SoundManager {
    constructor() {
        this.ctx = null;
        this.sfxBus = null;
        this.musicBus = null;
        this.buffers = new Map();
        this.musicSrc = null;
        this.wantMusic = false;
        this.sfx = true;
    }
    /** 소리를 켠다. 여러 번 불러도 되고, 멈춰 있으면(iOS) 다시 돌린다. */
    init() {
        if (this.ctx) {
            this.wake();
            return;
        }
        try {
            this.ctx = new AudioContext();
        }
        catch {
            return;
        }
        this.wake(); // iOS 는 멈춘 채로 태어난다
        this.sfxBus = this.ctx.createGain();
        this.musicBus = this.ctx.createGain();
        this.musicBus.gain.value = MUSIC_VOLUME;
        this.sfxBus.connect(this.ctx.destination);
        this.musicBus.connect(this.ctx.destination);
        for (const file of new Set(Object.values(FILES)))
            void this.load(file);
        if (this.wantMusic)
            void this.startMusic();
    }
    /** 멈춰 있으면 돌린다. 아직 누르지 않아 거절되어도 다음 소리에서 다시 해 본다. */
    wake() {
        if (this.ctx && this.ctx.state !== 'running')
            this.ctx.resume().catch(() => { });
    }
    async load(file) {
        const have = this.buffers.get(file);
        if (have || !this.ctx)
            return have ?? null;
        try {
            const buf = await this.ctx.decodeAudioData(await assetBytes(`asset/snd/${file}.${file === MUSIC ? 'mp3' : 'wav'}`));
            this.buffers.set(file, buf);
            return buf;
        }
        catch {
            return null;
        } // 소리가 없어도 게임은 된다
    }
    play(name, rate = 1, gain = 1) {
        const buf = this.buffers.get(FILES[name]);
        if (!this.sfx || !this.ctx || !this.sfxBus || !buf)
            return;
        this.wake();
        const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
        src.buffer = buf;
        src.playbackRate.value = rate;
        g.gain.value = gain;
        src.connect(g).connect(this.sfxBus);
        src.start();
    }
    setMusic(on) {
        this.wantMusic = on;
        if (on)
            void this.startMusic();
        else {
            this.musicSrc?.stop();
            this.musicSrc = null;
        }
    }
    async startMusic() {
        const buf = await this.load(MUSIC);
        // 읽는 동안 껐거나 이미 켜졌으면 그만둔다.
        if (!buf || !this.ctx || !this.musicBus || !this.wantMusic || this.musicSrc)
            return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.loopStart = MUSIC_LOOP.start;
        src.loopEnd = MUSIC_LOOP.start + MUSIC_LOOP.length;
        src.connect(this.musicBus);
        src.start(0, MUSIC_LOOP.start);
        this.musicSrc = src;
    }
    /** 화면이 가려지면 멈추고, 돌아오면 잇는다. */
    setVisible(on) {
        if (!this.ctx)
            return;
        if (on)
            this.wake();
        else
            this.ctx.suspend().catch(() => { });
    }
}
//# sourceMappingURL=sound.js.map