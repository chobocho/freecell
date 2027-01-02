import { FreecellGame } from './freecell.js';
import { Renderer } from './renderer.js';
import { InputHandler } from './input.js';
import { SoundManager } from './sound.js';
import { guardBack, inApp, leavePage } from './leave.js';
import { runSplash } from './splash.js';
import { GameStorage, formatSavedAt } from './storage.js';
import { DeckIndex, TableauDeck } from './deck.js';
import { CardNumber } from './card.js';
import { nextGameNumber, randomLfsrState } from './lfsr.js';
import { UNSOLVABLE_GAMES } from './gamenumber.js';
import { assetUrl, loadImage } from './assets.js';
import { buzzMs } from './feel.js';
import { loadSettings, saveSettings } from './settings.js';
import { emptyStats, formatTime, loadStats, recordGame, saveStats } from './stats.js';
import { backgroundOf, bgImage, frontOf } from './theme.js';
import { Ui, cardPic } from './ui.js';
import { DIFFICULTIES, DIFFICULTY_LABEL, isDifficulty, difficultyOf, nextGameNumberOfDifficulty, } from './difficulty.js';
import { req } from './dom.js';
const LEVEL_CHOICES = ['random', ...DIFFICULTIES];
const isLevel = (v) => v === 'random' || isDifficulty(v);
const LEVEL_KEY = 'freecell-difficulty';
/** 자동 올리기에서 한 장이 뜨고 다음 장이 뜰 때까지 */
const AUTO_STEP_MS = 120;
/** 이겼을 때의 도장(무늬의 폭발)이 보이는 시간 */
const WIN_STAMP_MS = 1300;
/** 끝의 연출을 기다리는 상한. 가려진 창처럼 화면이 갱신되지 않으면 연출은 영영 끝나지 않는다. */
const WIN_CAP_MS = 9000;
const FAIL_CAP_MS = 4000;
/** 이만큼은 지나야 눌러서 건너뛸 수 있다: 마지막 수를 둔 손가락이나 물음에 답한 누름이 연출을 끊지 않게. */
const SKIP_AFTER_MS = 350;
// ─── GameController ────────────────────────────────────────────────────────
class GameController {
    constructor() {
        this.game = new FreecellGame();
        this.sound = new SoundManager();
        this.splash = null;
        this.storage = new GameStorage();
        this.settings = loadSettings();
        this.ui = new Ui(() => { this.sound.init(); this.sound.play('click'); });
        this.canvas = req('game-canvas');
        this.renderer = new Renderer(this.canvas);
        /** 번호를 비워 둔 새 게임이 어느 난이도에서 번호를 고를지 (localStorage 에 기억) */
        this.level = 'random';
        /** 선택 방식별 LFSR 상태 (없으면 첫 사용 때 무작위 위치에서 시작) */
        this.lfsrState = {};
        this.startTime = 0;
        this.elapsed = 0;
        this.timerInterval = 0;
        this._saveTimer = 0;
        this._frame = 0;
        /** 자동 올리기가 도는 중이면 다음 걸음의 타이머 */
        this._autoTimer = 0;
        this._autoCount = 0;
        /** 승리·포기·다시 하기의 연출이 도는 동안은 어떤 조작도 받지 않는다 */
        this._ending = false;
        /** 나갈지 묻는 창이 떠 있는가. 그동안 끝난 연출이 할 일은 _afterExit 에 미뤄 둔다. */
        this._exitOpen = false;
        this._afterExit = null;
        /** 결과 창이 떠 있으면 그것을 다시 띄우는 법 */
        this._showingResult = null;
        /** 도는 연출을 건너뛰는 법. armed: 연출 도중에 눌렀고, 떼면 건너뛴다. */
        this._skip = null;
        /** 이어하기에 남아 있지만 아직 열지 않은 판. 새 게임을 하면 버려진다. */
        this._saved = null;
        /** 연출이 끝난 뒤의 일을 새 판이 시작되면 버리기 위한 번호 */
        this._round = 0;
        this.elMoves = req('moves-value');
        this.elGameInfo = req('game-info');
        this.elTimer = req('timer-value');
        this.elUndo = req('btn-undo');
        this.elAuto = req('btn-auto-complete');
        this.elRestart = req('btn-restart');
        this.elPause = req('btn-pause');
        this.start$ = req('start-overlay');
        this.renderer.onLand = f => this._onLand(f);
        this.renderer.onBeat = (beat, n) => this._onBeat(beat, n);
        this.input = new InputHandler(this.canvas, this.game, this.renderer, {
            onNewGame: () => this._requestNewGame(),
            onUndo: () => this._undo(),
            onPause: () => this._pause(),
            onHelp: () => this._toggleHelp(),
            onAutoComplete: () => this._autoComplete(),
            onMoveCard: (from, to, count) => this._handleMove(from, to, count),
            onAutoMove: (from) => this._handleAutoMove(from),
            onDropBack: (drag, over) => this._dropBack(drag, over),
            onInvalid: () => this.sound.play('error', 1, 0.6),
            onChange: () => this._draw(),
            canGrab: () => !this._autoTimer && !this._ending,
            isBlocked: () => this.ui.isOpen || this._onStart() || this._ending,
            onEscapeModal: () => this.ui.escape(),
        });
    }
    // ── 초기화 ─────────────────────────────────────────────────────────────
    start() {
        const ready = this._load();
        this.splash = runSplash(ready);
        return ready;
    }
    async _load() {
        try {
            const v = localStorage.getItem(LEVEL_KEY);
            if (isLevel(v))
                this.level = v;
        }
        catch { /* 읽을 수 없으면 기본값 */ }
        this._bindButtons();
        this._bindPage();
        this._applySettings();
        await Promise.all([this.renderer.art.use(this.settings.front), this.storage.init()]);
        this.renderer.resize();
        for (const c of LEVEL_CHOICES) {
            const v = await this.storage.loadLfsrState(c === 'random' ? undefined : c);
            if (v !== null)
                this.lfsrState[c] = v;
        }
        await this._checkSavedGame();
        this._updateUI();
        // 이펙트와 얼굴 그림은 처음 쓸 때 늦게 뜨지 않게 미리 읽어 둔다.
        for (const f of ['bohee_think', 'bohee_happy', 'bohee_tip', 'jihee_ask'])
            void loadImage(`asset/img/talk_${f}.webp`);
        void loadImage('asset/img/art_fx_star.webp');
        void loadImage('asset/img/art_fx_suits.webp');
    }
    _onStart() { return !this.start$.classList.contains('hidden'); }
    _bindButtons() {
        const on = (id, run) => {
            req(id).addEventListener('click', e => {
                this.sound.init();
                this.sound.play('click');
                e.currentTarget.blur(); // Space 와 Enter 가 단추를 다시 누르지 않게
                run();
            });
        };
        on('btn-new', () => this._requestNewGame());
        on('btn-restart', () => this._requestRestart());
        on('btn-undo', () => this._undo());
        on('btn-auto-complete', () => this._autoComplete());
        on('btn-pause', () => this._pause());
        on('btn-settings', () => this._openSettings());
        on('btn-exit', () => this._askExit());
        on('start-exit', () => this._askExit());
        this.startNumber = this.ui.numberField(() => this._startFrom(this.startNumber));
        req('start-number').replaceWith(this.startNumber.el);
        on('overlay-start-btn', () => this._startFrom(this.startNumber));
        on('overlay-continue-btn', () => void this._continueGame());
        on('start-help', () => this._toggleHelp());
        on('start-stats', () => this._openStats(() => this._resume()));
        on('start-settings', () => this._openSettings());
        this.ui.levels(document.querySelector('#start-overlay [data-levels]'), () => this.level, v => this._setLevel(v));
    }
    _bindPage() {
        guardBack(() => this._goBack());
        new ResizeObserver(() => { this.renderer.resize(); this._drawNow(); }).observe(this.canvas);
        const saveNow = () => { if (this._playing())
            this._saveNow(); };
        window.addEventListener('pagehide', saveNow);
        window.addEventListener('beforeunload', saveNow);
        document.addEventListener('visibilitychange', () => {
            const hidden = document.visibilityState === 'hidden';
            // 다른 앱이나 탭으로 가거나 화면을 끄면 저절로 일시정지한다. 시계는 시각의 차이로 재므로, 멈추지 않으면
            // 타이머가 쉬어도 돌아왔을 때 가려진 시간이 한꺼번에 더해진다. 멈출 판이 없으면 _pause 는 아무것도 하지 않는다.
            if (hidden) {
                this.input.clearSelection();
                this._pause();
                saveNow();
            }
            this.sound.setVisible(!hidden);
            if (!hidden)
                this._draw();
        });
        this.canvas.addEventListener('pointerdown', () => { this.sound.init(); this._armSkip(); });
        this.canvas.addEventListener('pointerup', () => this._doSkip());
        window.addEventListener('keydown', e => { if (!['Control', 'Alt', 'Meta', 'Shift', 'Tab'].includes(e.key))
            this._armSkip(); });
        window.addEventListener('keyup', () => this._doSkip());
    }
    // ── 설정 ────────────────────────────────────────────────────────────────
    /** 설정 값을 화면과 소리에 입힌다. */
    _applySettings() {
        const s = this.settings, bg = backgroundOf(s.bg);
        const root = document.documentElement.style;
        root.setProperty('--base', bg.base);
        root.setProperty('--accent', bg.accent);
        document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg.base);
        req('bg').style.backgroundImage = `url(${assetUrl(bgImage(bg.id))})`;
        this.renderer.fx = s.fx;
        this.renderer.accent = bg.accent;
        this.sound.sfx = s.sfx;
        this.sound.setMusic(s.music);
        // 시작 화면의 부채꼴도 고른 카드로
        const front = frontOf(s.front);
        const fan = ['s10', 'hj', 'cq', 'dk', 'sa'].map(n => cardPic(front, n));
        fan.forEach((el, i) => { el.style.transform = `rotate(${(i - 2) * 13}deg)`; });
        req('start-fan').replaceChildren(...fan);
    }
    _changeSettings(patch) {
        Object.assign(this.settings, patch);
        saveSettings(this.settings);
        this._applySettings();
        if (patch.front)
            void this.renderer.art.use(this.settings.front).then(() => this._draw());
    }
    _openSettings() {
        if (this._ending)
            return;
        this._hold();
        this.ui.settings(this.settings, this.game.state === 'pause', {
            change: p => this._changeSettings(p),
            close: () => this._resume(),
            help: () => this._openHelp(),
            stats: () => this._openStats(() => this._openSettings()),
            giveUp: () => this._requestGiveUp(),
        });
    }
    // ── 통계 ────────────────────────────────────────────────────────────────
    _openStats(back) {
        this.ui.stats(loadStats(), back, () => {
            const again = () => this._openStats(back);
            this.ui.ask('bohee_think', '통계를 모두 지울까요? 지우면 되돌릴 수 없어요.', [
                { label: '그대로 두기', kind: 'go', run: again },
                { label: '지우기', kind: 'stop', run: () => { saveStats(emptyStats()); again(); } },
            ], again);
        });
    }
    /** 끝난 판을 통계에 더한다. 한 수도 두지 않은 판과, 난이도를 알 수 없는 번호 없는 옛 판은 세지 않는다. */
    _record(game, moves, won) {
        const level = difficultyOf(game);
        if (level && moves > 0)
            saveStats(recordGame(loadStats(), level, won ? { seconds: this.elapsed, moves } : null));
    }
    _setLevel(v) {
        if (!isLevel(v))
            return;
        this.level = v;
        // 저장소를 쓸 수 없어도(사생활 보호 모드 등) 이번 실행 동안은 선택이 유지된다.
        try {
            localStorage.setItem(LEVEL_KEY, v);
        }
        catch { /* 무시 */ }
    }
    // ── 저장 / 불러오기 ────────────────────────────────────────────────────
    async _checkSavedGame() {
        const snap = await this.storage.load();
        req('overlay-continue-btn').classList.toggle('hidden', !snap);
        this._saved = snap && { game: snap.gameNumber, moves: snap.moveCount };
        if (snap)
            req('saved-info').textContent = `${formatSavedAt(snap.savedAt)} · 이동 ${snap.moveCount}회 · ${formatTime(snap.elapsed)}`;
    }
    async _continueGame() {
        const snap = await this.storage.load();
        this._saved = null; // 이제 버려지는 판이 아니라 두는 판이다
        if (!snap) {
            this._newGame();
            return;
        }
        this._begin();
        const restoredElapsed = this.game.restore(snap);
        if (restoredElapsed === null) {
            await this.storage.clear();
            this._newGame();
            return;
        }
        this.elapsed = restoredElapsed;
        if (this.game.state === 'pause')
            this.game.resume();
        this._startTimer();
        this._updateUI();
    }
    /** 지금 판을 바로 저장한다. 페이지가 닫힐 때도 불리므로 기다리지 않는다. */
    _saveNow() {
        this._syncElapsed();
        void this.storage.save(this.game.serialize(this.elapsed));
    }
    _scheduleSave() {
        clearTimeout(this._saveTimer);
        this._saveTimer = window.setTimeout(() => { if (this._playing())
            this._saveNow(); }, 800);
    }
    /** 끝난 판은 이어하기에서 지운다. 기다리던 자동저장이 되살리지 않게 함께 멈춘다. */
    _forgetSave() {
        clearTimeout(this._saveTimer);
        void this.storage.clear();
    }
    // ── 게임 흐름 ───────────────────────────────────────────────────────────
    /** 판을 새로 여는 모든 길이 지나는 곳: 남은 연출, 창, 타이머를 치운다. */
    _begin() {
        this._round++;
        this._exitOpen = false;
        this._afterExit = this._showingResult = null;
        this._ending = false;
        this._skip = null;
        this._stopAuto();
        this._stopTimer();
        this.sound.init();
        this.renderer.stopEffects();
        this.input.clearSelection();
        this.ui.close();
        this.ui.clearStamp();
        this.start$.classList.add('hidden');
    }
    /** 번호 칸에 적힌 대로 새 판을 연다. 잘못 적었으면 칸이 스스로 알리고 여기서는 아무것도 하지 않는다. */
    _startFrom(field) {
        const n = field.read();
        if (n !== null)
            this._newGame(n === 'blank' ? undefined : n);
    }
    _newGame(gameNumber = this._nextRandomGameNumber()) {
        // 두던 판이나, 이어하지 않은 저장된 판을 버리는 것은 진 것으로 센다.
        const left = this._playing() ? { game: this.game.gameNumber, moves: this.game.moveCount } : this._saved;
        if (left)
            this._record(left.game, left.moves, false);
        this._saved = null;
        this._begin();
        this._forgetSave();
        this.game.deal(gameNumber);
        this._dealt();
    }
    /** deal() 시 저장한 초기 배치로 되돌려 재시작 (새 셔플 없음) */
    _restartSameDeal() {
        this._begin();
        if (!this.game.restart()) {
            this._newGame();
            return;
        }
        this._dealt();
    }
    /** 카드를 한 장씩 나눠 준다. */
    _dealt() {
        this.elapsed = 0;
        this._startTimer();
        this.sound.play('shuffle', 1, 0.7);
        this.renderer.deal(this.game, { style: 'deal', gap: 24, delay: 120 });
        this._updateUI();
        this._scheduleSave();
    }
    /** 창을 띄우는 동안 판을 멈춘다. */
    _hold() {
        this._stopAuto();
        if (this.game.state !== 'play')
            return;
        this.game.pause();
        this._stopTimer();
        this._veil();
    }
    /** 시계가 멈춘 동안에는 판을 흐린다: 멈춰 두고 수를 궁리할 수 없게. 끝의 연출은 그대로 보인다. */
    _veil() {
        this.canvas.classList.toggle('veiled', this.game.state === 'pause' && !this._ending);
    }
    /** 창을 닫고 판을 잇는다. */
    _resume() {
        this.ui.close();
        if (this.game.state !== 'pause')
            return;
        this.game.resume();
        this._startTimer();
        this._updateUI();
    }
    _playing() { return this.game.state === 'play' || this.game.state === 'pause'; }
    /**
     * 새 게임: 난이도나 번호를 고르는 물음을 띄운다. 하던 판이 있으면 그것이 사라진다고 말한다.
     * @param back 그만두었을 때 돌아갈 곳. 없으면 하던 판이다.
     */
    _requestNewGame(back) {
        if (this._ending)
            return;
        const playing = this._playing(), stay = back ?? (() => this._resume());
        this._hold();
        const levels = document.createElement('div'), box = document.createElement('div');
        levels.className = 'levels';
        this.ui.levels(levels, () => this.level, v => this._setLevel(v));
        const number = this.ui.numberField(() => this._startFrom(number));
        box.className = 'setup';
        box.append(levels, number.el);
        this.ui.ask('bohee_think', playing ? '하던 판은 사라져요. 새 게임을 시작할까요?' : '어떤 판으로 할까요? 번호를 비워 두면 골라 드려요.', [
            { label: playing ? '계속하기' : '닫기', kind: playing ? 'go' : 'plain', run: stay },
            { label: '새 게임', kind: playing ? 'stop' : 'go', run: () => this._startFrom(number) },
        ], stay, box);
    }
    _requestRestart() {
        if (this._ending || !this._playing() || !this.game.canRestart)
            return;
        this._hold();
        this.ui.ask('bohee_think', '같은 카드 배열로 처음부터 다시 할까요?', [
            { label: '계속하기', kind: 'go', run: () => this._resume() },
            { label: '다시 하기', kind: 'stop', run: () => this._doRestart() },
        ], () => this._resume());
    }
    _requestGiveUp() {
        this.renderer.prepareBurn();
        this.ui.ask('jihee_ask', '이 판을 포기할까요? 하던 판은 저장되지 않아요.', [
            { label: '계속하기', kind: 'go', run: () => this._resume() },
            { label: '포기', kind: 'stop', run: () => this._onFail() },
        ], () => this._resume());
    }
    /** 다시 하기 실행: 카드를 한 더미로 걷은 다음 같은 배열로 다시 시작한다. */
    _doRestart() {
        this.ui.close();
        this._ending = true;
        this._forgetSave();
        this._finish(FAIL_CAP_MS, done => this.renderer.startSweepEffect(this.game, done), () => this._unlessExiting(() => this._restartSameDeal()));
        this._updateUI();
    }
    /**
     * 끝의 연출을 돌리고, 끝나면 then 을 한 번 한다. capMs 가 지나도 끝나지 않으면 연출을 버리고 넘어간다:
     * 그동안은 입력을 받지 않으므로, 상한이 없으면 화면이 갱신되지 않을 때 판이 멈춘 것처럼 된다.
     */
    _finish(capMs, start, then) {
        const round = this._round;
        let over = false;
        const once = () => {
            if (over || round !== this._round)
                return;
            over = true;
            this._skip = null;
            then();
        };
        /** 연출을 버리고 바로 넘어간다. */
        const cut = () => {
            if (over || round !== this._round)
                return;
            this.renderer.stopEffects();
            this.sound.stopBurn();
            this.ui.clearStamp();
            once();
        };
        window.setTimeout(cut, capMs);
        this._skip = { from: performance.now() + SKIP_AFTER_MS, armed: false, run: cut };
        start(once);
    }
    /**
     * 연출 도중에 판이나 글쇠를 누르면 건너뛴다. 누를 때가 아니라 뗄 때 넘어간다:
     * 누르는 순간에 결과 창이 뜨면, 이어지는 뗌이나 글쇠의 되풀이가 그 창의 단추를 누를 수 있다.
     */
    _armSkip() {
        if (this._skip && !this.ui.isOpen && performance.now() >= this._skip.from)
            this._skip.armed = true;
    }
    _doSkip() {
        if (this._skip?.armed && !this.ui.isOpen)
            this._skip.run();
    }
    /**
     * LFSR 을 전진시켜 다음 게임 번호를 고르고 새 상태를 저장한다 (풀 수 없는 판은 제외).
     * 상태는 난이도마다 따로 두므로 난이도를 바꿔도 각자의 순서가 이어지고, 한 바퀴 동안 같은 판이 나오지 않는다.
     */
    _nextRandomGameNumber() {
        const level = this.level, state = this.lfsrState[level] ?? randomLfsrState();
        const r = level === 'random'
            ? nextGameNumber(state, UNSOLVABLE_GAMES)
            : nextGameNumberOfDifficulty(level, state, UNSOLVABLE_GAMES);
        this.lfsrState[level] = r.state;
        void this.storage.saveLfsrState(r.state, level === 'random' ? undefined : level);
        return r.gameNumber;
    }
    /** 판의 이름: "#번호 난이도" (번호가 없는 옛 저장본은 "-") */
    _gameInfoText() {
        const n = this.game.gameNumber, level = difficultyOf(n);
        return n > 0 ? `#${n}${level ? ` ${DIFFICULTY_LABEL[level]}` : ''}` : '-';
    }
    _pause() {
        if (this._ending || this.game.state !== 'play')
            return;
        this._hold();
        this._saveNow();
        this.ui.ask('bohee_happy', '잠깐 쉬어 가요. 하던 판은 저장해 두었어요.', [
            { label: '계속하기', kind: 'go', run: () => this._resume() },
        ], () => this._resume());
    }
    _toggleHelp() {
        if (this._ending)
            return;
        if (this.ui.isOpen)
            this._resume();
        else
            this._openHelp();
    }
    _openHelp() {
        this._hold();
        this.ui.help(frontOf(this.settings.front), () => this._resume());
    }
    // ── 뒤로가기와 나가기 ──────────────────────────────────────────────────
    /** 뒤로가기: 열린 창부터 한 단계씩 닫고, 닫을 것이 없으면 나갈지 묻는다. 앱에서는 묻는 중에 한 번 더 누르면 나간다. */
    _goBack() {
        if (this.splash?.up) {
            this.splash.skip();
            return;
        }
        if (this._exitOpen && inApp()) {
            leavePage(() => { });
            return;
        }
        if (!this.ui.isOpen)
            this._askExit();
        else if (this.ui.canGoBack)
            this.ui.escape(); // 묻는 창에서는 "계속하기"와 같다
        else
            this._askExit(this._showingResult ?? undefined); // 결과 창: 계속하면 결과로 돌아온다
    }
    /** @param back "계속하기"를 골랐을 때 돌아갈 곳. 없으면 하던 판이나 시작 화면이다. */
    _askExit(back) {
        const playing = this._playing() && !this._ending;
        if (playing) {
            this._hold();
            this._saveNow();
        }
        this._exitOpen = true;
        const stay = () => {
            this._exitOpen = false;
            const waiting = this._afterExit;
            this._afterExit = null;
            if (this._ending || waiting) {
                this.ui.close();
                waiting?.();
            }
            else if (back)
                back();
            else
                this._resume();
        };
        this.ui.ask('bohee_think', playing ? '게임을 종료할까요? 하던 판은 저장해 두었어요.' : '게임을 종료할까요?', [
            { label: '계속하기', kind: 'go', run: stay },
            { label: '종료', kind: 'stop', run: () => leavePage(() => { stay(); this.ui.toast('뒤로가기를 한 번 더 누르면 종료됩니다.', 'bohee_tip', 3000); }) },
        ], stay);
    }
    /** 연출이 끝난 뒤의 일. 나갈지 묻는 중이면 답을 들은 다음에 한다: 묻는 창이 저절로 바뀌지 않는다. */
    _unlessExiting(run) {
        if (this._exitOpen)
            this._afterExit = run;
        else
            run();
    }
    // ── 한 수 ───────────────────────────────────────────────────────────────
    /** 수를 두고, 두기 전의 자리(before)에서 새 자리로 카드를 날린다. */
    _after(before, opts) {
        this.renderer.fly(before, this.game, opts);
        this._updateUI();
        this._scheduleSave();
        if (this.game.state === 'win')
            this._onWin();
        else if (opts.style === 'slam')
            this._maybeAutoComplete();
    }
    /** 파운데이션에 놓이면 1, K 로 한 무늬가 끝나면 2. */
    _strengthOf(to) {
        if (to > DeckIndex.Found4)
            return 0;
        return this.game.getDeck(to).top()?.number === CardNumber.King ? 2 : 1;
    }
    _handleMove(from, to, count) {
        if (this._autoTimer)
            return false; // 자동 올리기가 도는 중
        const before = this.renderer.spots(this.game, this.input.getDragState());
        // 옮길 수 있는 장수를 넘으면 잘라서 옮기지 않고 거절한다: 뜻하지 않은 카드가 움직이지 않게.
        if (!this.game.moveCard(from, to, count)) {
            this.sound.play('error', 1, 0.6);
            return false;
        }
        this._after(before, { style: 'slam', strength: this._strengthOf(to), gap: 34 });
        return true;
    }
    _handleAutoMove(from) {
        if (this.game.state !== 'play' || this._autoTimer)
            return;
        const before = this.renderer.spots(this.game);
        const top = this.game.getDeck(from).top();
        if (this.game.autoMoveToFoundation(from) === null || !top)
            return;
        this._after(before, { style: 'slam', strength: top.number === CardNumber.King ? 2 : 1 });
    }
    /** 받아 줄 곳이 없으면 제자리로 미끄러져 돌아간다. */
    _dropBack(drag, over) {
        this.renderer.flyHome(drag, this.game);
        const L = this.renderer.getLayout();
        const r = this.renderer.getCardRect(drag.fromDeck, Math.max(0, this.game.getDeck(drag.fromDeck).size() - drag.cards.length), this.game);
        const far = Math.hypot(drag.x - drag.offsetX - r.x, drag.y - drag.offsetY - r.y) > L.cardW * 0.5;
        if (far)
            this.sound.play('back');
        // 규칙에는 맞는데 빈 자리가 모자란 것이면 몇 장까지 되는지 알려 준다: 프리셀에서 가장 헷갈리는 곳이다.
        if (over === null || over === drag.fromDeck)
            return;
        const deck = this.game.getDeck(over);
        if (!(deck instanceof TableauDeck) || !deck.canAccept(drag.cards[0]))
            return;
        // 놓을 곳이 빈 줄이면 그 줄은 세지 않는다.
        const max = this.game.maxMovableCount(this.game.emptyFreeCellCount(), this.game.emptyTableauCount(over));
        if (drag.cards.length > max) {
            this.ui.toast(`빈 자리가 모자라요. 지금은 ${max}장까지 옮길 수 있어요.`, 'bohee_tip', 2600);
        }
    }
    _undo() {
        if (this.game.state !== 'play' || this._ending || this._autoTimer || !this.game.canUndo)
            return;
        // 끌던 카드는 되돌리기 전의 판이 기준이라, 그대로 놓으면 보이던 것과 다른 카드가 옮겨질 수 있다.
        this.input.clearSelection();
        const before = this.renderer.spots(this.game);
        this.game.undo();
        this.sound.play('back');
        this._after(before, { style: 'glide' });
    }
    // ── 자동 올리기: 한 장씩 탁, 탁 ───────────────────────────────────────────
    /** 남은 카드를 모두 올릴 수 있게 되면 저절로 끝까지 올린다. */
    _maybeAutoComplete() {
        if (this._autoTimer || this.game.state !== 'play' || !this.game.canAutoComplete())
            return;
        this._autoCount = 0;
        this._autoTimer = window.setTimeout(() => this._autoStep(), AUTO_STEP_MS);
        this._updateUI();
    }
    /** 단추와 A 글쇠: 판을 끝낼 수 없어도, 지금 올릴 수 있는 카드를 이어지는 것까지 모두 올린다. */
    _autoComplete() {
        if (this.game.state !== 'play' || this._ending || this._autoTimer)
            return;
        if (!this.game.hasFoundationMove()) {
            this.ui.toast('지금 올릴 수 있는 카드가 없어요.');
            return;
        }
        this._autoCount = 0;
        this._autoStep();
    }
    _autoStep() {
        this._autoTimer = 0;
        const before = this.renderer.spots(this.game);
        // 어느 칸이 늘었는지로 세기를 정한다.
        const sizes = [0, 1, 2, 3].map(i => this.game.getDeck(i).size());
        if (this.game.autoMoveOne() === null) {
            this._updateUI();
            return;
        }
        const to = [0, 1, 2, 3].find(i => this.game.getDeck(i).size() > sizes[i]) ?? 0;
        this._autoCount++;
        // 다음 걸음을 먼저 예약해 두어야 _after 의 단추 상태가 "도는 중"으로 맞는다.
        if (this.game.state === 'play' && this.game.hasFoundationMove()) {
            this._autoTimer = window.setTimeout(() => this._autoStep(), this.settings.fx ? AUTO_STEP_MS : 0);
        }
        this._after(before, { style: 'slam', strength: this._strengthOf(to) });
    }
    _stopAuto() {
        clearTimeout(this._autoTimer);
        this._autoTimer = 0;
        this._autoCount = 0;
    }
    // ── 닿는 순간 ───────────────────────────────────────────────────────────
    _onLand(f) {
        if (f.style === 'deal') {
            this.sound.play('deal', 0.94 + Math.random() * 0.12, 0.6);
            return;
        }
        if (f.style !== 'slam')
            return;
        const s = f.last ? f.strength : 0;
        // 자동 올리기가 이어지는 동안에는 멈칫하지 않고, 소리가 한 장마다 조금씩 높아진다.
        const run = this._autoCount > 1;
        this.renderer.impact({ ...f, strength: s }, !run);
        if (s === 0)
            this.sound.play(f.last ? 'place1' : 'place2');
        else if (s === 1)
            this.sound.play(run ? 'slap2' : 'slap', run ? Math.min(1.5, 0.95 + this._autoCount * 0.02) : 1);
        else {
            this.sound.play('slam');
            // 마지막 무늬면 곧 승리의 도장이 찍힌다: 그림은 한 번에 하나.
            if (this.game.state !== 'win')
                this._suitDone(f);
        }
        if (f.last)
            this._buzz(s);
    }
    _suitDone(f) {
        this.sound.play('finish', 1, 0.8);
        if (!this.settings.fx)
            return;
        const L = this.renderer.getLayout(), size = Math.min(L.cardW * 3.4, 420);
        // 화면 밖으로 잘리지 않게 안쪽으로 민다.
        const x = Math.min(L.W - size / 2, Math.max(size / 2, f.x1 + L.cardW / 2));
        this.ui.stamp('star', x, Math.max(size / 2, f.y1 + L.cardH / 2), size, 1300);
    }
    // ── 끝 ──────────────────────────────────────────────────────────────────
    _onWin() {
        this._stopTimer();
        this._record(this.game.gameNumber, this.game.moveCount, true);
        this._stopAuto();
        this._forgetSave();
        this._ending = true;
        const show = (done) => this.renderer.whenLanded(() => {
            if (!this.settings.fx)
                this.sound.play('win'); // 연출이 있으면 터지는 순간에 난다
            this.renderer.startWinEffect(this.game, done);
            this._draw();
        });
        this._finish(WIN_CAP_MS, show, () => this._unlessExiting(() => this._showResult(true)));
    }
    _buzz(s) { if (this.settings.vibrate)
        navigator.vibrate?.(buzzMs(s)); }
    /** 끝의 연출이 알려 주는 순간에 소리와 진동, 도장을 맞춘다. */
    _onBeat(beat, n) {
        if (beat === 'bounce')
            this.sound.play(n % 2 ? 'place1' : 'place2', 0.9 + n * 0.03, 0.55); // 튕길수록 음이 오른다
        else if (beat === 'gather')
            this.sound.play('shuffle', 1.1, 0.8);
        else if (beat === 'sweep')
            this.sound.play('back');
        else if (beat === 'burn') {
            this.sound.burn();
            this._buzz(1);
        }
        else {
            const L = this.renderer.getLayout();
            this.sound.play('win');
            this.sound.play('slam', 0.8);
            this._buzz(2);
            this.ui.stamp('suits', L.W / 2, L.H / 2, Math.min(L.W, L.H) * 0.92, WIN_STAMP_MS);
        }
    }
    /** 패배(포기) 이펙트 */
    _onFail() {
        this.ui.close();
        this._stopTimer();
        this._forgetSave();
        this.input.clearSelection();
        this._record(this.game.gameNumber, this.game.moveCount, false);
        this.game.giveUp();
        this._ending = true;
        this._finish(FAIL_CAP_MS, done => this.renderer.startFailEffect(this.game, done), () => { this.sound.play('lose'); this._unlessExiting(() => this._showResult(false)); });
        this._updateUI();
    }
    _showResult(won) {
        this._ending = false;
        const back = () => this._showResult(won);
        this.ui.result({
            won, game: this._gameInfoText(), moves: this.game.moveCount, time: formatTime(this.elapsed),
            next: () => this._newGame(),
            again: this.game.canRestart ? () => this._restartSameDeal() : null,
            pick: () => this._requestNewGame(back),
            exit: () => this._askExit(back),
        });
        this._showingResult = back;
    }
    // ── UI 업데이트 ─────────────────────────────────────────────────────────
    _updateUI() {
        this.elMoves.textContent = String(this.game.moveCount);
        this.elGameInfo.textContent = this._gameInfoText();
        this.elTimer.textContent = formatTime(this.elapsed);
        // 눌러도 아무 일이 없는 단추는 꺼 둔다.
        const on = this._playing() && !this._ending;
        this.elUndo.disabled = !on || !!this._autoTimer || !this.game.canUndo;
        this.elAuto.disabled = !on || !!this._autoTimer || !this.game.hasFoundationMove();
        this.elRestart.disabled = !on || !this.game.canRestart;
        this.elPause.disabled = !on;
        this._veil();
        this._draw();
    }
    // ── 타이머 ─────────────────────────────────────────────────────────────
    _startTimer() {
        this._stopTimer();
        this.startTime = Date.now() - this.elapsed * 1000;
        this.timerInterval = window.setInterval(() => {
            this.elapsed = (Date.now() - this.startTime) / 1000;
            this.elTimer.textContent = formatTime(this.elapsed);
        }, 1000);
    }
    _stopTimer() {
        if (!this.timerInterval)
            return;
        this._syncElapsed();
        clearInterval(this.timerInterval);
        this.timerInterval = 0;
    }
    /** 화면의 시간은 1초마다 바뀌지만, 저장과 결과에는 지금 이 순간까지 센다. */
    _syncElapsed() {
        if (this.timerInterval)
            this.elapsed = (Date.now() - this.startTime) / 1000;
    }
    // ── 그리기: 바뀐 것이 있을 때만 ────────────────────────────────────────
    _draw() {
        if (this._frame)
            return;
        this._frame = requestAnimationFrame(() => { this._frame = 0; this._drawNow(); });
    }
    _drawNow() {
        if (this.renderer.render(this.game, this.input.getDragState(), this.input.getKeyboardState()))
            this._draw();
    }
}
// ─── 진입점 ────────────────────────────────────────────────────────────────
const controller = new GameController();
controller.start().catch(console.error);
//# sourceMappingURL=main.js.map