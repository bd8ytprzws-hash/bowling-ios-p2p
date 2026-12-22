/**
 * بولينق لشخصين — عميل اللعبة (Canvas Physics + Web Audio + WebSocket Sync)
 * يدعم اللعب عبر خادم محلي بين هاتفي iPhone أو اللعب بالتناوب على نفس الهاتف.
 */

'use strict';

(() => {
  // ==================== ثوابت المسار والفيزياء (إحداثيات منطقية موحدة) ====================
  // نستخدم عرض مسار ثابت 1.0 (من -0.5 إلى +0.5 داخل الخشب) وطول 2.2 حتى تتطابق الفيزياء بين جميع أحجام الشاشات.
  const LANE = {
    halfWidth: 0.44,       // نصف عرض سطح الخشب
    gutterHalfWidth: 0.56, // نصف العرض شامل المجرى الجانبي
    ballStartY: 0.14,      // موقع الكرة قبل خط الرمي (أسفل الشاشة = y صغير)
    foulLineY: 0.28,
    arrowsY: 0.78,
    headPinY: 1.84,
    pinRowGap: 0.105,
    pinColGap: 0.115,
    backWallY: 2.16,
    worldMaxY: 2.28,
    ballRadius: 0.056,
    pinRadius: 0.032,
  };

  // ترتيب الدبابيس القياسي (10 دبابيس)
  function createInitialPins() {
    const pins = [];
    let id = 0;
    for (let row = 0; row < 4; row++) {
      const count = row + 1;
      const y = LANE.headPinY + row * LANE.pinRowGap;
      const rowWidth = (count - 1) * LANE.pinColGap;
      for (let col = 0; col < count; col++) {
        const x = -rowWidth / 2 + col * LANE.pinColGap;
        pins.push({
          id: id++,
          homeX: x,
          homeY: y,
          x,
          y,
          z: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          angle: 0,
          vAngle: 0,
          fallProgress: 0, // 0 = واقف، 1 = ساقط بالكامل
          standing: true,
          knocked: false,
          active: true,
        });
      }
    }
    return pins;
  }

  // ==================== المؤثرات الصوتية (Web Audio API) ====================
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.rollGain = null;
      this.rollOsc = null;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    toggle() {
      this.enabled = !this.enabled;
      if (!this.enabled) this.stopRoll();
      return this.enabled;
    }

    startRoll() {
      if (!this.enabled || !this.ctx) return;
      this.stopRoll();
      try {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();
        osc.type = 'sawtooth';
        osc.frequency.value = 62;
        filter.type = 'lowpass';
        filter.frequency.value = 180;
        gain.gain.value = 0.001;
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        gain.gain.exponentialRampToValueAtTime(0.05, this.ctx.currentTime + 0.15);
        this.rollOsc = osc;
        this.rollGain = gain;
      } catch (_) {}
    }

    updateRoll(speedRatio) {
      if (!this.rollOsc || !this.rollGain || !this.ctx) return;
      const now = this.ctx.currentTime;
      this.rollOsc.frequency.setTargetAtTime(48 + speedRatio * 34, now, 0.05);
      this.rollGain.gain.setTargetAtTime(0.015 + speedRatio * 0.045, now, 0.05);
    }

    stopRoll() {
      if (this.rollGain && this.ctx) {
        try {
          this.rollGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.04);
        } catch (_) {}
      }
      if (this.rollOsc) {
        try {
          this.rollOsc.stop(this.ctx.currentTime + 0.12);
        } catch (_) {}
      }
      this.rollOsc = null;
      this.rollGain = null;
    }

    playPinHit(intensity = 0.7) {
      if (!this.enabled || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const vol = Math.min(0.28, 0.08 + intensity * 0.2);

        // ضربة خشبية قصيرة
        const bufferSize = Math.floor(this.ctx.sampleRate * 0.09);
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.24));
        }
        const noise = this.ctx.createBufferSource();
        noise.buffer = buffer;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 900 + Math.random() * 750;
        filter.Q.value = 2.4;

        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

        noise.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        noise.start(now);

        // رنين دبوس البولينق الخفيف
        const osc = this.ctx.createOscillator();
        const oscGain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520 + Math.random() * 190, now);
        osc.frequency.exponentialRampToValueAtTime(240, now + 0.075);
        oscGain.gain.setValueAtTime(vol * 0.45, now);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.connect(oscGain);
        oscGain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.09);
      } catch (_) {}
    }

    playGutter() {
      if (!this.enabled || !this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(140, now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.28);
        gain.gain.setValueAtTime(0.18, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.31);
      } catch (_) {}
    }

    playStrike() {
      if (!this.enabled || !this.ctx) return;
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, i) => {
        setTimeout(() => {
          try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.48);
          } catch (_) {}
        }, i * 75);
      });
    }

    playSpare() {
      if (!this.enabled || !this.ctx) return;
      const notes = [440, 554.37, 659.25];
      notes.forEach((freq, i) => {
        setTimeout(() => {
          try {
            const now = this.ctx.currentTime;
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.001, now);
            gain.gain.linearRampToValueAtTime(0.12, now + 0.02);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
            osc.connect(gain);
            gain.connect(this.ctx.destination);
            osc.start(now);
            osc.stop(now + 0.35);
          } catch (_) {}
        }, i * 70);
      });
    }
  }

  const sound = new SoundEngine();

  // ==================== حساب النتائج القياسي (10 جولات) ====================
  function calculateScorecard(rolls) {
    const frames = [];
    let rollIndex = 0;
    let runningTotal = 0;

    for (let frame = 1; frame <= 10; frame++) {
      if (frame < 10) {
        const r1 = rolls[rollIndex];
        if (r1 === undefined) {
          frames.push({ frame, symbols: [], score: null });
          continue;
        }
        if (r1 === 10) {
          const b1 = rolls[rollIndex + 1];
          const b2 = rolls[rollIndex + 2];
          let score = null;
          if (b1 !== undefined && b2 !== undefined) {
            runningTotal += 10 + b1 + b2;
            score = runningTotal;
          }
          frames.push({ frame, symbols: ['X'], score });
          rollIndex += 1;
        } else {
          const r2 = rolls[rollIndex + 1];
          if (r2 === undefined) {
            frames.push({ frame, symbols: [r1 === 0 ? '-' : String(r1)], score: null });
            rollIndex += 1;
            continue;
          }
          if (r1 + r2 === 10) {
            const b1 = rolls[rollIndex + 2];
            let score = null;
            if (b1 !== undefined) {
              runningTotal += 10 + b1;
              score = runningTotal;
            }
            frames.push({ frame, symbols: [r1 === 0 ? '-' : String(r1), '/'], score });
          } else {
            runningTotal += r1 + r2;
            frames.push({
              frame,
              symbols: [r1 === 0 ? '-' : String(r1), r2 === 0 ? '-' : String(r2)],
              score: runningTotal,
            });
          }
          rollIndex += 2;
        }
      } else {
        const r1 = rolls[rollIndex];
        const r2 = rolls[rollIndex + 1];
        const r3 = rolls[rollIndex + 2];
        const symbols = [];
        if (r1 !== undefined) symbols.push(r1 === 10 ? 'X' : r1 === 0 ? '-' : String(r1));
        if (r2 !== undefined) {
          if (r1 === 10) symbols.push(r2 === 10 ? 'X' : r2 === 0 ? '-' : String(r2));
          else if (r1 + r2 === 10) symbols.push('/');
          else symbols.push(r2 === 0 ? '-' : String(r2));
        }
        if (r3 !== undefined) {
          if (r2 === 10 || (r1 !== 10 && r1 + r2 === 10)) {
            symbols.push(r3 === 10 ? 'X' : r3 === 0 ? '-' : String(r3));
          } else if (r1 === 10 && r2 + r3 === 10) {
            symbols.push('/');
          } else {
            symbols.push(r3 === 0 ? '-' : String(r3));
          }
        }
        const needsThird = r1 !== undefined && r2 !== undefined && (r1 === 10 || r1 + r2 === 10);
        let score = null;
        if (r1 !== undefined && r2 !== undefined && (!needsThird || r3 !== undefined)) {
          runningTotal += r1 + r2 + (needsThird ? r3 : 0);
          score = runningTotal;
        }
        frames.push({ frame: 10, symbols, score });
      }
    }
    return { frames, total: runningTotal };
  }

  function createLocalGameState(name0, color0) {
    return {
      phase: 'aiming',
      currentPlayer: 0,
      frame: 1,
      rollInFrame: 1,
      standingPins: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
      players: [
        { id: 0, name: name0 || 'اللاعب 1', color: color0 || '#c83e37', rolls: [], connected: true },
        { id: 1, name: 'اللاعب 2', color: color0 === '#1f7a8c' ? '#d9a441' : '#1f7a8c', rolls: [], connected: true },
      ],
      winner: null,
    };
  }

  function getTurnRolls(rolls, frame) {
    let idx = 0;
    for (let f = 1; f < frame; f++) {
      idx += rolls[idx] === 10 ? 1 : 2;
    }
    return { r1: rolls[idx], r2: rolls[idx + 1], r3: rolls[idx + 2] };
  }

  function advanceLocalState(state, knockedCount) {
    const player = state.players[state.currentPlayer];
    player.rolls.push(knockedCount);
    const { r1, r2, r3 } = getTurnRolls(player.rolls, state.frame);

    let eventType = 'normal';
    let resetPins = false;
    let endTurn = false;

    if (state.frame < 10) {
      if (state.rollInFrame === 1) {
        if (knockedCount === 10) {
          eventType = 'strike';
          endTurn = true;
          resetPins = true;
        } else {
          if (knockedCount === 0) eventType = 'gutter';
          state.rollInFrame = 2;
        }
      } else {
        if (r1 + knockedCount === 10) eventType = 'spare';
        else if (knockedCount === 0) eventType = 'gutter';
        endTurn = true;
        resetPins = true;
      }
    } else {
      if (state.rollInFrame === 1) {
        if (knockedCount === 10) {
          eventType = 'strike';
          resetPins = true;
        } else if (knockedCount === 0) eventType = 'gutter';
        state.rollInFrame = 2;
      } else if (state.rollInFrame === 2) {
        if (r1 === 10) {
          if (knockedCount === 10) {
            eventType = 'strike';
            resetPins = true;
          } else if (knockedCount === 0) eventType = 'gutter';
          state.rollInFrame = 3;
        } else if (r1 + r2 === 10) {
          eventType = 'spare';
          resetPins = true;
          state.rollInFrame = 3;
        } else {
          if (knockedCount === 0) eventType = 'gutter';
          endTurn = true;
          resetPins = true;
        }
      } else {
        if (knockedCount === 10 && (r2 === 10 || r1 + r2 === 10)) eventType = 'strike';
        else if (r1 === 10 && r2 < 10 && r2 + r3 === 10) eventType = 'spare';
        else if (knockedCount === 0) eventType = 'gutter';
        endTurn = true;
        resetPins = true;
      }
    }

    if (endTurn) {
      if (state.currentPlayer === 0) {
        state.currentPlayer = 1;
        state.rollInFrame = 1;
      } else if (state.frame === 10) {
        state.phase = 'finished';
        const s0 = calculateScorecard(state.players[0].rolls).total;
        const s1 = calculateScorecard(state.players[1].rolls).total;
        state.winner = s0 > s1 ? 0 : s1 > s0 ? 1 : 'draw';
      } else {
        state.frame += 1;
        state.currentPlayer = 0;
        state.rollInFrame = 1;
      }
    }
    if (state.phase !== 'finished') state.phase = 'aiming';
    if (resetPins) state.standingPins = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    return { eventType, resetPins, endTurn };
  }

  // ==================== مراجع العناصر ====================
  const dom = {
    lobbyScreen: document.getElementById('lobby-screen'),
    gameScreen: document.getElementById('game-screen'),
    connStatus: document.getElementById('connection-status'),
    connText: document.getElementById('connection-text'),
    nameInput: document.getElementById('player-name-input'),
    colorPicker: document.getElementById('color-picker'),
    roomCodeInput: document.getElementById('room-code-input'),
    btnCreateRoom: document.getElementById('btn-create-room'),
    btnJoinRoom: document.getElementById('btn-join-room'),
    btnLocalMode: document.getElementById('btn-local-mode'),
    lobbyError: document.getElementById('lobby-error'),

    btnLeaveGame: document.getElementById('btn-leave-game'),
    btnSoundToggle: document.getElementById('btn-sound-toggle'),
    btnScorecard: document.getElementById('btn-scorecard'),
    hudModeLabel: document.getElementById('hud-mode-label'),
    hudFrameLabel: document.getElementById('hud-frame-label'),

    playerCards: [document.getElementById('player-card-0'), document.getElementById('player-card-1')],
    pDots: [document.getElementById('p0-dot'), document.getElementById('p1-dot')],
    pNames: [document.getElementById('p0-name'), document.getElementById('p1-name')],
    pStatuses: [document.getElementById('p0-status'), document.getElementById('p1-status')],
    pScores: [document.getElementById('p0-score'), document.getElementById('p1-score')],

    canvasContainer: document.getElementById('canvas-container'),
    canvas: document.getElementById('bowling-canvas'),
    eventBanner: document.getElementById('event-banner'),
    eventTitle: document.getElementById('event-title'),
    eventSub: document.getElementById('event-sub'),
    emojiLayer: document.getElementById('emoji-layer'),
    toastBar: document.getElementById('toast-bar'),
    swipeHint: document.getElementById('swipe-hint'),
    swipeHintText: document.getElementById('swipe-hint-text'),

    waitingOverlay: document.getElementById('waiting-overlay'),
    waitingRoomCode: document.getElementById('waiting-room-code'),
    btnCopyLink: document.getElementById('btn-copy-link'),
    btnShareLink: document.getElementById('btn-share-link'),
    lanUrlDisplay: document.getElementById('lan-url-display'),

    spinButtons: [...document.querySelectorAll('.spin-btn')],
    emojiButtons: [...document.querySelectorAll('.emoji-btn')],

    scorecardModal: document.getElementById('scorecard-modal'),
    scorecardBackdrop: document.getElementById('scorecard-backdrop'),
    btnCloseScorecard: document.getElementById('btn-close-scorecard'),
    scorecardContent: document.getElementById('scorecard-content'),

    gameoverModal: document.getElementById('gameover-modal'),
    gameoverWinnerText: document.getElementById('gameover-winner-text'),
    finalBoxes: [document.getElementById('final-box-0'), document.getElementById('final-box-1')],
    finalNames: [document.getElementById('final-name-0'), document.getElementById('final-name-1')],
    finalNums: [document.getElementById('final-num-0'), document.getElementById('final-num-1')],
    btnRematch: document.getElementById('btn-rematch'),
    btnGameoverScorecard: document.getElementById('btn-gameover-scorecard'),
    btnGameoverHome: document.getElementById('btn-gameover-home'),
  };

  // ==================== حالة التطبيق ====================
  const app = {
    mode: 'online', // 'online' | 'local'
    transport: 'auto', // 'ws' | 'p2p'
    ws: null,
    wsConnected: false,
    peer: null,
    peerConn: null,
    p2pHostState: null,
    p2pThrowSeq: 0,
    p2pPendingSeq: null,
    roomCode: null,
    playerIndex: -1,
    selectedColor: '#c83e37',
    serverLanUrl: window.location.origin + window.location.pathname.replace(/\/$/, ''),
    gameState: null,
    inGame: false,
    rollSeqLocal: 0,
    activeThrowSeq: null,
    isMyTurn() {
      if (!this.gameState || this.gameState.phase !== 'aiming') return false;
      if (this.mode === 'local') return true;
      return this.gameState.currentPlayer === this.playerIndex;
    },
  };

  // ==================== حالة الكانفاس والفيزياء ====================
  const ctx = dom.canvas.getContext('2d');
  let viewW = 360;
  let viewH = 560;
  let laneRect = { left: 40, right: 320, top: 20, bottom: 540, width: 280, height: 520 };

  let pins = createInitialPins();
  const ball = {
    x: 0,
    y: LANE.ballStartY,
    vx: 0,
    vy: 0,
    spin: 0,
    rollRot: 0,
    rolling: false,
    inGutter: false,
    gutterSide: 0,
    hidden: false,
    color: '#c83e37',
  };

  // شريط تنظيف الدبابيس (Pinsetter Sweep)
  const sweep = {
    active: false,
    y: 0, // 0 = أعلى المخفي، 1 = أسفل منطقة الدبابيس
    phase: 'idle', // 'down' | 'up'
  };

  // جسيمات الاحتفال (Confetti)
  let confetti = [];
  let sparks = [];
  let ballTrail = [];
  let shakeTime = 0;
  let shakeIntensity = 0;

  function triggerShake(intensity = 5, duration = 0.16) {
    shakeIntensity = Math.max(shakeIntensity, intensity);
    shakeTime = Math.max(shakeTime, duration);
  }

  function spawnImpactSparks(wx, wy, count = 8) {
    const p = project(wx, wy);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 140;
      sparks.push({
        x: p.x,
        y: p.y - 8 * p.scale,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        size: 1.8 + Math.random() * 2.4,
        life: 0.28 + Math.random() * 0.22,
        maxLife: 0.5,
      });
    }
  }

  // تحكم السحب باللمس
  const aim = {
    startX: 0,
    angle: 0,
    spinPreset: 0,
    dragging: false,
    pointerId: null,
    dragOriginX: 0,
    dragOriginY: 0,
    dragCurrX: 0,
    dragCurrY: 0,
    dragMode: 'position', // 'position' | 'swipe'
    samples: [],
    lastPreviewSend: 0,
  };

  let remoteAim = { active: false, startX: 0, angle: 0, spin: 0 };
  let simTimer = 0;
  let simRunning = false;
  let rollReported = false;
  let hitPairs = new Set();
  let lastFrameTime = performance.now();

  // ==================== الاتصال (خادم محلي WebSocket أو مباشر P2P بدون كمبيوتر) ====================
  function getShareUrl() {
    if (!app.roomCode) return window.location.href.split('?')[0];
    const base = app.transport === 'ws'
      ? app.serverLanUrl
      : window.location.origin + window.location.pathname;
    const cleanBase = base.endsWith('/') ? base : base + '/';
    return `${cleanBase}?room=${app.roomCode}`;
  }

  let peerLoadPromise = null;

  function loadPeerJS() {
    if (window.Peer) return Promise.resolve(window.Peer);
    if (peerLoadPromise) return peerLoadPromise;

    const urls = [
      'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
      'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
    ];

    peerLoadPromise = new Promise((resolve, reject) => {
      let idx = 0;
      const tryNext = () => {
        if (window.Peer) {
          resolve(window.Peer);
          return;
        }
        if (idx >= urls.length) {
          peerLoadPromise = null;
          reject(new Error('peerjs_load_failed'));
          return;
        }
        const script = document.createElement('script');
        script.src = urls[idx++];
        script.async = true;
        script.onload = () => (window.Peer ? resolve(window.Peer) : tryNext());
        script.onerror = () => tryNext();
        document.head.appendChild(script);
      };
      tryNext();
    });

    return peerLoadPromise;
  }

  function isStaticHost() {
    const h = window.location.hostname || '';
    return (
      window.location.protocol === 'file:' ||
      h.endsWith('github.io') ||
      h.endsWith('pages.dev') ||
      h.endsWith('netlify.app') ||
      h.endsWith('vercel.app')
    );
  }

  function initTransport() {
    if (isStaticHost()) {
      enableP2PMode();
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 900);

    fetch('/api/info', { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error('no-local-server');
        return r.json();
      })
      .then((data) => {
        clearTimeout(timer);
        if (data && data.port) {
          app.transport = 'ws';
          if (Array.isArray(data.urls) && data.urls.length > 0) {
            app.serverLanUrl = data.urls[0];
          }
          connectWebSocket();
        } else {
          enableP2PMode();
        }
      })
      .catch(() => {
        clearTimeout(timer);
        enableP2PMode();
      });
  }

  function enableP2PMode() {
    app.transport = 'p2p';
    if (window.Peer) {
      app.wsConnected = true;
      setConnUI('online', 'جاهز للاتصال المباشر بين الهاتفين ✓');
      return;
    }

    app.wsConnected = false;
    setConnUI('connecting', 'جارٍ تجهيز الاتصال المباشر...');
    loadPeerJS()
      .then(() => {
        app.wsConnected = true;
        setConnUI('online', 'جاهز للاتصال المباشر بين الهاتفين ✓');
      })
      .catch(() => {
        app.wsConnected = false;
        setConnUI('offline', 'الاتصال المباشر غير متاح — يمكنك اللعب على نفس الهاتف');
      });
  }

  function updateWaitingRoomUrl() {
    if (!app.roomCode) return;
    dom.lanUrlDisplay.textContent = getShareUrl();
  }

  function connectWebSocket() {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}`;
    setConnUI('connecting', 'جارٍ الاتصال بالخادم المحلي...');

    try {
      const ws = new WebSocket(wsUrl);
      app.ws = ws;

      ws.addEventListener('open', () => {
        app.wsConnected = true;
        setConnUI('online', 'متصل بالخادم المحلي ✓');
        hideLobbyError();
      });

      ws.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(event.data);
          handleServerMessage(msg);
        } catch (_) {}
      });

      ws.addEventListener('close', () => {
        app.wsConnected = false;
        setConnUI('offline', 'انقطع الاتصال بالخادم');
        setTimeout(() => {
          if (!app.wsConnected && app.mode === 'online' && app.transport === 'ws') {
            connectWebSocket();
          }
        }, 2500);
      });

      ws.addEventListener('error', () => {
        app.wsConnected = false;
      });
    } catch (_) {
      setConnUI('offline', 'تعذّر الاتصال بالخادم المحلي');
    }
  }

  function cleanupPeer() {
    if (app.peerConn) {
      try { app.peerConn.close(); } catch (_) {}
      app.peerConn = null;
    }
    if (app.peer) {
      try { app.peer.destroy(); } catch (_) {}
      app.peer = null;
    }
    app.p2pHostState = null;
    app.p2pPendingSeq = null;
  }

  function p2pBroadcast(payload) {
    handleServerMessage(payload);
    if (app.peerConn && app.peerConn.open) {
      try { app.peerConn.send(payload); } catch (_) {}
    }
  }

  function p2pSendToGuest(payload) {
    if (app.peerConn && app.peerConn.open) {
      try { app.peerConn.send(payload); } catch (_) {}
    }
  }

  function handleP2PHostMessage(msg, fromPlayerIndex) {
    if (!msg || typeof msg.type !== 'string' || !app.p2pHostState) return;
    const st = app.p2pHostState;

    if (msg.type === 'join_room') {
      const guestName = String(msg.name || 'اللاعب 2').trim().slice(0, 18) || 'اللاعب 2';
      const guestColor = /^#[0-9a-fA-F]{6}$/.test(msg.color || '') ? msg.color : '#1f7a8c';
      st.players[1].name = guestName;
      st.players[1].color = guestColor;
      st.players[1].connected = true;
      if (st.phase === 'waiting') st.phase = 'aiming';

      p2pSendToGuest({
        type: 'room_joined',
        roomCode: app.roomCode,
        playerIndex: 1,
        state: JSON.parse(JSON.stringify(st)),
      });
      p2pBroadcast({
        type: 'state_update',
        state: JSON.parse(JSON.stringify(st)),
        notice: `${guestName} انضم إلى اللعبة!`,
      });
      return;
    }

    if (msg.type === 'aim_preview') {
      if (st.phase !== 'aiming' || fromPlayerIndex !== st.currentPlayer) return;
      const out = {
        type: 'aim_preview',
        startX: Math.max(-1, Math.min(1, Number(msg.startX) || 0)),
        angle: Math.max(-0.45, Math.min(0.45, Number(msg.angle) || 0)),
        spin: Math.max(-1, Math.min(1, Number(msg.spin) || 0)),
        dragging: Boolean(msg.dragging),
      };
      if (fromPlayerIndex === 0) p2pSendToGuest(out);
      else handleServerMessage(out);
      return;
    }

    if (msg.type === 'throw_ball') {
      if (st.phase !== 'aiming' || fromPlayerIndex !== st.currentPlayer) return;
      const throwData = {
        seq: ++app.p2pThrowSeq,
        playerIndex: fromPlayerIndex,
        startX: Math.max(-0.92, Math.min(0.92, Number(msg.startX) || 0)),
        angle: Math.max(-0.42, Math.min(0.42, Number(msg.angle) || 0)),
        speed: Math.max(0.32, Math.min(1.0, Number(msg.speed) || 0.72)),
        spin: Math.max(-1, Math.min(1, Number(msg.spin) || 0)),
        standingPins: [...st.standingPins],
      };
      st.phase = 'rolling';
      st.lastThrow = throwData;
      app.p2pPendingSeq = throwData.seq;
      p2pBroadcast({ type: 'throw_started', throwData });
      return;
    }

    if (msg.type === 'throw_result') {
      if (st.phase !== 'rolling' || fromPlayerIndex !== st.currentPlayer) return;
      if (Number(msg.seq) !== app.p2pPendingSeq) return;
      const prevSet = new Set(st.standingPins);
      const nextStanding = Array.isArray(msg.standingPins)
        ? [...new Set(msg.standingPins.map(Number).filter((n) => prevSet.has(n)))]
        : [];
      const knockedCount = Math.max(0, Math.min(prevSet.size, prevSet.size - nextStanding.length));
      st.standingPins = nextStanding;
      app.p2pPendingSeq = null;
      const outcome = advanceLocalState(st, knockedCount);
      p2pBroadcast({
        type: 'roll_complete',
        seq: Number(msg.seq),
        knockedCount,
        eventType: outcome.eventType,
        resetPins: outcome.resetPins,
        endTurn: outcome.endTurn,
        state: JSON.parse(JSON.stringify(st)),
      });
      return;
    }

    if (msg.type === 'rematch') {
      const p0 = st.players[0];
      const p1 = st.players[1];
      const fresh = createLocalGameState(p0.name, p0.color);
      fresh.players[1].name = p1.name;
      fresh.players[1].color = p1.color;
      fresh.players[1].connected = Boolean(app.peerConn && app.peerConn.open);
      fresh.phase = fresh.players[1].connected ? 'aiming' : 'waiting';
      app.p2pHostState = fresh;
      app.p2pPendingSeq = null;
      p2pBroadcast({ type: 'rematch_started', state: JSON.parse(JSON.stringify(fresh)) });
      return;
    }

    if (msg.type === 'quick_emoji') {
      const allowed = ['🔥', '👏', '😂', '😱', '🎯', '🎳'];
      if (!allowed.includes(msg.emoji)) return;
      p2pBroadcast({
        type: 'quick_emoji',
        from: fromPlayerIndex,
        name: st.players[fromPlayerIndex]?.name || '',
        emoji: msg.emoji,
      });
    }
  }

  function createP2PRoom(name, color, retries = 0) {
    if (!window.Peer) {
      showLobbyError('تعذّر تحميل الاتصال المباشر. تأكد من الاتصال بالإنترنت أو اختر اللعب على نفس الهاتف.');
      return;
    }
    cleanupPeer();
    setConnUI('connecting', 'جارٍ إنشاء الغرفة...');
    const code = String(Math.floor(1000 + Math.random() * 9000));
    const peerId = `bowling-iq-${code}`;

    const peer = new window.Peer(peerId);
    app.peer = peer;

    peer.on('open', () => {
      app.mode = 'online';
      app.roomCode = code;
      app.playerIndex = 0;
      const st = createLocalGameState(name, color);
      st.phase = 'waiting';
      st.players[1].name = 'بانتظار الشريك';
      st.players[1].connected = false;
      app.p2pHostState = st;
      setConnUI('online', 'جاهز للاتصال المباشر بين الهاتفين ✓');

      handleServerMessage({
        type: 'room_joined',
        roomCode: code,
        playerIndex: 0,
        state: JSON.parse(JSON.stringify(st)),
      });
    });

    peer.on('connection', (conn) => {
      if (app.peerConn && app.peerConn.open) {
        conn.on('open', () => {
          conn.send({ type: 'error', message: 'الغرفة ممتلئة بالفعل (لاعبان فقط).' });
          setTimeout(() => conn.close(), 300);
        });
        return;
      }
      app.peerConn = conn;
      conn.on('data', (data) => handleP2PHostMessage(data, 1));
      conn.on('close', () => {
        if (app.p2pHostState) {
          app.p2pHostState.players[1].connected = false;
          handleServerMessage({
            type: 'state_update',
            state: JSON.parse(JSON.stringify(app.p2pHostState)),
            notice: `${app.p2pHostState.players[1].name} انقطع اتصاله.`,
          });
        }
        app.peerConn = null;
      });
    });

    peer.on('error', (err) => {
      if (err && err.type === 'unavailable-id' && retries < 4) {
        createP2PRoom(name, color, retries + 1);
        return;
      }
      setConnUI('online', 'جاهز للاتصال المباشر بين الهاتفين ✓');
      showLobbyError('تعذّر إنشاء الغرفة المباشرة، حاول مرة أخرى.');
    });
  }

  function joinP2PRoom(code, name, color) {
    if (!window.Peer) {
      showLobbyError('تعذّر تحميل الاتصال المباشر. تأكد من الاتصال بالإنترنت.');
      return;
    }
    cleanupPeer();
    setConnUI('connecting', 'جارٍ الاتصال بغرفة شريكك...');
    dom.btnJoinRoom.disabled = true;

    const peer = new window.Peer();
    app.peer = peer;

    const failTimer = setTimeout(() => {
      dom.btnJoinRoom.disabled = false;
      showLobbyError('انتهت مهلة الاتصال. تأكد من الرمز وأن شريكك ما زال في شاشة الغرفة.');
      setConnUI('online', 'جاهز للاتصال المباشر بين الهاتفين ✓');
    }, 10000);

    peer.on('open', () => {
      const conn = peer.connect(`bowling-iq-${code}`, { reliable: true });
      app.peerConn = conn;

      conn.on('open', () => {
        clearTimeout(failTimer);
        dom.btnJoinRoom.disabled = false;
        app.mode = 'online';
        app.playerIndex = 1;
        app.roomCode = code;
        setConnUI('online', 'متصل بهاتف شريكك مباشرة ✓');
        conn.send({ type: 'join_room', roomCode: code, name, color });
      });

      conn.on('data', (data) => {
        handleServerMessage(data);
      });

      conn.on('close', () => {
        showToast('انقطع الاتصال بالمضيف.');
      });

      conn.on('error', () => {
        clearTimeout(failTimer);
        dom.btnJoinRoom.disabled = false;
        showLobbyError('تعذّر الاتصال بالغرفة.');
      });
    });

    peer.on('error', () => {
      clearTimeout(failTimer);
      dom.btnJoinRoom.disabled = false;
      setConnUI('online', 'جاهز للاتصال المباشر بين الهاتفين ✓');
      showLobbyError('لم يتم العثور على الغرفة. تأكد من رمز الغرفة المكون من 4 أرقام.');
    });
  }

  function sendWs(payload) {
    if (app.mode !== 'online') return false;
    if (app.transport === 'p2p') {
      if (app.playerIndex === 0 && app.p2pHostState) {
        handleP2PHostMessage(payload, 0);
        return true;
      }
      if (app.peerConn && app.peerConn.open) {
        app.peerConn.send(payload);
        return true;
      }
      return false;
    }
    if (!app.ws || app.ws.readyState !== WebSocket.OPEN) return false;
    app.ws.send(JSON.stringify(payload));
    return true;
  }

  function setConnUI(state, text) {
    dom.connStatus.className = `conn-pill conn-${state}`;
    dom.connText.textContent = text;
  }

  function showLobbyError(msg) {
    dom.lobbyError.textContent = msg;
    dom.lobbyError.classList.remove('hidden');
  }

  function hideLobbyError() {
    dom.lobbyError.classList.add('hidden');
  }

  function showToast(text) {
    dom.toastBar.textContent = text;
    dom.toastBar.classList.remove('hidden');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => dom.toastBar.classList.add('hidden'), 2400);
  }

  function showEventBanner(title, sub) {
    dom.eventTitle.textContent = title;
    dom.eventSub.textContent = sub;
    dom.eventBanner.classList.remove('hidden');
    // إعادة تشغيل الحركة
    dom.eventBanner.style.animation = 'none';
    void dom.eventBanner.offsetWidth;
    dom.eventBanner.style.animation = '';
    clearTimeout(showEventBanner._t);
    showEventBanner._t = setTimeout(() => dom.eventBanner.classList.add('hidden'), 1800);
  }

  function spawnConfetti(count = 46) {
    const colors = ['#e9b956', '#c83e37', '#f8f1e5', '#1f7a8c', '#4ad08a'];
    for (let i = 0; i < count; i++) {
      confetti.push({
        x: viewW * (0.2 + Math.random() * 0.6),
        y: viewH * 0.25,
        vx: (Math.random() - 0.5) * 420,
        vy: -140 - Math.random() * 260,
        size: 5 + Math.random() * 6,
        color: colors[i % colors.length],
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 10,
        life: 1.4 + Math.random() * 0.7,
      });
    }
  }

  function spawnFloatingEmoji(emoji) {
    const el = document.createElement('span');
    el.className = 'floating-emoji';
    el.textContent = emoji;
    el.style.left = `${14 + Math.random() * 72}%`;
    dom.emojiLayer.appendChild(el);
    setTimeout(() => el.remove(), 2000);
  }

  // ==================== معالجة رسائل الخادم ====================
  function handleServerMessage(msg) {
    if (msg.type === 'error') {
      showLobbyError(msg.message);
      return;
    }

    if (msg.type === 'room_joined') {
      app.mode = 'online';
      app.roomCode = msg.roomCode;
      app.playerIndex = msg.playerIndex;
      app.gameState = msg.state;
      enterGameScreen();
      syncPinsFromState(true);
      updateHUD();
      updateWaitingRoomUrl();
      return;
    }

    if (msg.type === 'state_update') {
      app.gameState = msg.state;
      if (msg.notice) showToast(msg.notice);
      updateHUD();
      if (!simRunning) {
        syncPinsFromState(false);
        resetBallForAim();
      }
      return;
    }

    if (msg.type === 'aim_preview') {
      if (!app.isMyTurn() && !simRunning) {
        remoteAim.active = msg.dragging;
        remoteAim.startX = msg.startX * LANE.halfWidth * 0.78;
        remoteAim.angle = msg.angle;
        remoteAim.spin = msg.spin;
        ball.x = remoteAim.startX;
      }
      return;
    }

    if (msg.type === 'throw_started') {
      remoteAim.active = false;
      const td = msg.throwData;
      app.activeThrowSeq = td.seq;
      if (app.gameState) {
        app.gameState.phase = 'rolling';
        app.gameState.standingPins = [...td.standingPins];
      }
      launchThrow(td);
      return;
    }

    if (msg.type === 'roll_complete') {
      app.gameState = msg.state;
      handleRollOutcome(msg.knockedCount, msg.eventType, msg.resetPins);
      return;
    }

    if (msg.type === 'rematch_started') {
      app.gameState = msg.state;
      dom.gameoverModal.classList.add('hidden');
      syncPinsFromState(true);
      resetBallForAim();
      updateHUD();
      showToast('بدأت مباراة جديدة! بالتوفيق 🎳');
      return;
    }

    if (msg.type === 'quick_emoji') {
      spawnFloatingEmoji(msg.emoji);
      return;
    }
  }

  // ==================== التنقل بين الشاشات وتحديث الواجهة ====================
  function enterGameScreen() {
    app.inGame = true;
    dom.lobbyScreen.classList.remove('active');
    dom.gameScreen.classList.add('active');
    dom.gameoverModal.classList.add('hidden');
    resizeCanvas();
  }

  function returnToLobby() {
    app.inGame = false;
    simRunning = false;
    sound.stopRoll();
    dom.gameScreen.classList.remove('active');
    dom.lobbyScreen.classList.add('active');
    dom.waitingOverlay.classList.add('hidden');
    dom.gameoverModal.classList.add('hidden');
    dom.scorecardModal.classList.add('hidden');
  }

  function updateHUD() {
    const s = app.gameState;
    if (!s) return;

    dom.hudModeLabel.textContent = app.mode === 'local' ? 'لعب على نفس الهاتف' : `غرفة #${app.roomCode}`;
    dom.hudFrameLabel.textContent =
      s.phase === 'finished' ? 'انتهت المباراة' : `الجولة ${s.frame} / 10 — رمية ${Math.min(s.rollInFrame, 3)}`;

    for (let i = 0; i < 2; i++) {
      const p = s.players[i];
      const sc = calculateScorecard(p.rolls);
      dom.pNames[i].textContent = p.name;
      dom.pDots[i].style.background = `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.45), ${p.color} 48%, rgba(0,0,0,0.55))`;
      dom.pScores[i].textContent = String(sc.total);

      const isActive = s.phase !== 'finished' && s.currentPlayer === i;
      dom.playerCards[i].classList.toggle('active', isActive);

      if (s.phase === 'finished') {
        dom.pStatuses[i].textContent = s.winner === i ? 'الفائز 🏆' : s.winner === 'draw' ? 'تعادل' : 'انتهت';
      } else if (s.phase === 'waiting') {
        dom.pStatuses[i].textContent = p.connected ? 'جاهز' : 'بانتظار';
      } else if (isActive) {
        if (app.mode === 'local') {
          dom.pStatuses[i].textContent = 'دوره الآن';
        } else {
          dom.pStatuses[i].textContent = i === app.playerIndex ? 'دورك الآن!' : 'يرمي الآن...';
        }
      } else {
        dom.pStatuses[i].textContent = p.connected ? 'ينتظر دوره' : 'غير متصل';
      }
    }

    // شاشة انتظار الشريك
    if (app.mode === 'online' && s.phase === 'waiting') {
      dom.waitingRoomCode.textContent = app.roomCode;
      dom.waitingOverlay.classList.remove('hidden');
      if (navigator.share) {
        dom.btnShareLink.classList.remove('hidden');
      }
    } else {
      dom.waitingOverlay.classList.add('hidden');
    }

    // إرشاد السحب
    if (s.phase === 'aiming') {
      if (app.isMyTurn()) {
        dom.swipeHint.classList.remove('hidden');
        dom.swipeHintText.textContent =
          app.mode === 'local'
            ? `دور ${s.players[s.currentPlayer].name}: اسحب للأعلى للرمي ⬆️`
            : 'حرّك الكرة يميناً ويساراً ثم اسحب للأعلى للرمي ⬆️';
      } else {
        dom.swipeHint.classList.remove('hidden');
        dom.swipeHintText.textContent = `شاهد رمية ${s.players[s.currentPlayer].name}...`;
      }
    } else {
      dom.swipeHint.classList.add('hidden');
    }

    // نافذة النهاية
    if (s.phase === 'finished') {
      const s0 = calculateScorecard(s.players[0].rolls).total;
      const s1 = calculateScorecard(s.players[1].rolls).total;
      dom.finalNames[0].textContent = s.players[0].name;
      dom.finalNames[1].textContent = s.players[1].name;
      dom.finalNums[0].textContent = String(s0);
      dom.finalNums[1].textContent = String(s1);
      dom.finalBoxes[0].classList.toggle('winner', s.winner === 0);
      dom.finalBoxes[1].classList.toggle('winner', s.winner === 1);

      if (s.winner === 'draw') {
        dom.gameoverWinnerText.textContent = 'تعادل رائع بينكما! 🤝';
      } else {
        dom.gameoverWinnerText.textContent = `مبروك لـ ${s.players[s.winner].name}! 🎉`;
      }
      setTimeout(() => {
        if (app.gameState && app.gameState.phase === 'finished') {
          dom.gameoverModal.classList.remove('hidden');
        }
      }, 950);
    }
  }

  function renderScorecardModal() {
    const s = app.gameState;
    if (!s) return;

    const cards = s.players.map((p) => ({
      player: p,
      data: calculateScorecard(p.rolls),
    }));

    let html = '<table class="scorecard-table"><thead><tr><th>اللاعب</th>';
    for (let f = 1; f <= 10; f++) {
      html += `<th>${f}</th>`;
    }
    html += '<th>المجموع</th></tr></thead><tbody>';

    for (const c of cards) {
      html += `<tr><td class="scorecard-player-name">${escapeHtml(c.player.name)}</td>`;
      for (const fr of c.data.frames) {
        const syms = fr.symbols.length ? fr.symbols.join(' ') : '&nbsp;';
        const score = fr.score !== null ? fr.score : '&nbsp;';
        html += `<td><div class="frame-rolls">${syms}</div><div class="frame-score">${score}</div></td>`;
      }
      html += `<td class="total-cell">${c.data.total}</td></tr>`;
    }

    html += '</tbody></table>';
    dom.scorecardContent.innerHTML = html;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case '&': return '&amp;';
        case '<': return '&lt;';
        case '>': return '&gt;';
        case '"': return '&quot;';
        case "'": return '&#39;';
        default: return ch;
      }
    });
  }

  // ==================== مزامنة الدبابيس والكرة ====================
  function syncPinsFromState(forceReset) {
    const s = app.gameState;
    const standingSet = new Set(s ? s.standingPins : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    if (forceReset) {
      pins = createInitialPins();
    }
    for (const pin of pins) {
      const shouldStand = standingSet.has(pin.id);
      pin.active = shouldStand;
      pin.standing = shouldStand;
      pin.knocked = !shouldStand;
      pin.x = pin.homeX;
      pin.y = pin.homeY;
      pin.vx = 0;
      pin.vy = 0;
      pin.angle = 0;
      pin.vAngle = 0;
      pin.fallProgress = shouldStand ? 0 : 1;
    }
  }

  function resetBallForAim() {
    const s = app.gameState;
    ball.x = aim.startX;
    ball.y = LANE.ballStartY;
    ball.vx = 0;
    ball.vy = 0;
    ball.spin = 0;
    ball.rolling = false;
    ball.inGutter = false;
    ball.gutterSide = 0;
    ball.hidden = false;
    if (s && s.players[s.currentPlayer]) {
      ball.color = s.players[s.currentPlayer].color;
    }
  }

  function launchThrow(td) {
    const standingSet = new Set(td.standingPins);
    pins = createInitialPins();
    for (const pin of pins) {
      const alive = standingSet.has(pin.id);
      pin.active = alive;
      pin.standing = alive;
      pin.knocked = !alive;
      pin.fallProgress = alive ? 0 : 1;
    }

    const s = app.gameState;
    ball.color = s && s.players[td.playerIndex] ? s.players[td.playerIndex].color : '#c83e37';
    ball.x = td.startX * LANE.halfWidth * 0.78;
    ball.y = LANE.ballStartY;
    const speedMag = 1.05 + td.speed * 1.15; // سرعة متزنة وممتعة
    ball.vx = Math.sin(td.angle) * speedMag;
    ball.vy = Math.cos(td.angle) * speedMag;
    ball.spin = td.spin;
    ball.rolling = true;
    ball.inGutter = false;
    ball.gutterSide = 0;
    ball.hidden = false;

    hitPairs.clear();
    simTimer = 0;
    simRunning = true;
    rollReported = false;
    sound.unlock();
    sound.startRoll();
    updateHUD();
  }

  function handleRollOutcome(knockedCount, eventType, resetPins) {
    if (eventType === 'strike') {
      showEventBanner('سترايك! 🎳', 'ضربة كاملة مذهلة!');
      spawnConfetti(60);
      sound.playStrike();
    } else if (eventType === 'spare') {
      showEventBanner('سبير! ✨', 'إسقاط جميع الدبابيس المتبقية!');
      spawnConfetti(38);
      sound.playSpare();
    } else if (eventType === 'gutter') {
      showEventBanner('في المجرى! 😅', 'حظ أوفر في الرمية القادمة');
    } else if (knockedCount >= 7) {
      showEventBanner(`${knockedCount} دبابيس!`, 'رمية قوية جداً!');
    } else if (knockedCount > 0) {
      showEventBanner(`${knockedCount} ${knockedCount === 1 ? 'دبوس' : knockedCount === 2 ? 'دبوسان' : 'دبابيس'}`, 'أحسنت!');
    }

    // حركة ذراع تنظيف الدبابيس ثم إعادة الترتيب
    triggerSweep(() => {
      syncPinsFromState(resetPins);
      aim.startX = 0;
      aim.angle = 0;
      resetBallForAim();
      updateHUD();
    });
  }

  function triggerSweep(onDone) {
    sweep.active = true;
    sweep.phase = 'down';
    sweep.y = 0;
    sweep._onDone = onDone;
    sweep._swapped = false;
  }

  // ==================== حلقة الفيزياء (Fixed-step friendly) ====================
  function stepPhysics(dt) {
    // تحديث حركة الكونفيتي
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 520 * dt;
      c.rot += c.vRot * dt;
      c.life -= dt;
      if (c.life <= 0) confetti.splice(i, 1);
    }

    // تحديث شريط التنظيف
    if (sweep.active) {
      if (sweep.phase === 'down') {
        sweep.y += dt * 2.4;
        if (sweep.y >= 1) {
          sweep.y = 1;
          sweep.phase = 'up';
          if (!sweep._swapped && sweep._onDone) {
            sweep._swapped = true;
            sweep._onDone();
          }
        }
      } else {
        sweep.y -= dt * 2.4;
        if (sweep.y <= 0) {
          sweep.y = 0;
          sweep.active = false;
          sweep.phase = 'idle';
        }
      }
    }

    // تحديث اهتزاز الكاميرا الخفيف
    if (shakeTime > 0) {
      shakeTime = Math.max(0, shakeTime - dt);
      if (shakeTime === 0) shakeIntensity = 0;
    }

    // تحديث شرارات الاصطدام
    for (let i = sparks.length - 1; i >= 0; i--) {
      const sp = sparks[i];
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.vy += 320 * dt;
      sp.life -= dt;
      if (sp.life <= 0) sparks.splice(i, 1);
    }

    // تحديث أثر سرعة الكرة
    for (let i = ballTrail.length - 1; i >= 0; i--) {
      ballTrail[i].life -= dt * 4.2;
      if (ballTrail[i].life <= 0) ballTrail.splice(i, 1);
    }

    if (!simRunning) return;
    simTimer += dt;

    // حركة الكرة
    if (ball.rolling) {
      // منحنى اللفّ (Hook) يصبح أقوى في النصف الثاني من المسار
      if (!ball.inGutter && ball.y > 0.35 && ball.y < LANE.backWallY) {
        const oilFactor = ball.y > 1.05 ? 1.55 : 0.45;
        ball.vx += ball.spin * 0.42 * oilFactor * dt;
      }

      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.rollRot += ball.vy * dt * 15;

      // حفظ أثر ناعم للكرة أثناء الدحرجة السريعة
      if (!ball.inGutter && Math.hypot(ball.vx, ball.vy) > 0.9) {
        ballTrail.push({ x: ball.x, y: ball.y, life: 0.55 });
        if (ballTrail.length > 10) ballTrail.shift();
      }

      // مقاومة خفيفة
      const drag = ball.inGutter ? 0.992 : 0.996;
      ball.vx *= Math.pow(drag, dt * 60);
      ball.vy *= Math.pow(drag, dt * 60);

      sound.updateRoll(Math.min(1, Math.hypot(ball.vx, ball.vy) / 2.2));

      // دخول المجرى الجانبي
      if (!ball.inGutter && Math.abs(ball.x) > LANE.halfWidth - LANE.ballRadius * 0.35 && ball.y > LANE.foulLineY + 0.08) {
        ball.inGutter = true;
        ball.gutterSide = Math.sign(ball.x);
        ball.vx = 0;
        ball.vy = Math.max(0.95, ball.vy * 0.92);
        sound.playGutter();
        if (navigator.vibrate) navigator.vibrate(28);
      }

      if (ball.inGutter) {
        const targetX = ball.gutterSide * (LANE.halfWidth + 0.06);
        ball.x += (targetX - ball.x) * Math.min(1, dt * 14);
      }

      // خلف المسار
      if (ball.y > LANE.backWallY + 0.06) {
        ball.rolling = false;
        ball.hidden = true;
        sound.stopRoll();
      }
    }

    // تصادم الكرة مع الدبابيس
    if (ball.rolling && !ball.inGutter) {
      for (const pin of pins) {
        if (!pin.active) continue;
        const dx = pin.x - ball.x;
        const dy = pin.y - ball.y;
        const dist = Math.hypot(dx, dy);
        const minDist = LANE.ballRadius + LANE.pinRadius;
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          pin.x += nx * overlap * 0.85;
          pin.y += ny * overlap * 0.85;

          const relVx = ball.vx - pin.vx;
          const relVy = ball.vy - pin.vy;
          const impact = relVx * nx + relVy * ny;
          if (impact > 0) {
            const impulse = impact * 1.52;
            pin.vx += nx * impulse + ball.spin * 0.16;
            pin.vy += ny * impulse + 0.22;
            pin.vz = Math.max(pin.vz, Math.min(1.8, impact * 0.72 + Math.random() * 0.35));
            pin.knocked = true;
            pin.standing = false;
            pin.vAngle = (nx >= 0 ? 1 : -1) * (5 + Math.random() * 7);

            // انحراف خفيف جداً للكرة لأنها أثقل من الدبوس
            ball.vx -= nx * impulse * 0.11;
            ball.vy -= ny * impulse * 0.055;

            const key = `b-${pin.id}`;
            if (!hitPairs.has(key)) {
              hitPairs.add(key);
              const strength = Math.min(1, impact / 1.7);
              sound.playPinHit(strength);
              spawnImpactSparks(pin.x, pin.y, 7);
              triggerShake(3.2 + strength * 4.5, 0.14);
              if (navigator.vibrate) navigator.vibrate(Math.round(14 + strength * 22));
            }
          }
        }
      }
    }

    // تصادم الدبابيس مع بعضها
    for (let i = 0; i < pins.length; i++) {
      const a = pins[i];
      if (!a.active) continue;
      for (let j = i + 1; j < pins.length; j++) {
        const b = pins[j];
        if (!b.active) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = LANE.pinRadius * 2.18;
        if (dist > 0 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) * 0.5;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlong = rvx * nx + rvy * ny;
          if (velAlong < 0) {
            const imp = -velAlong * 0.9;
            a.vx -= nx * imp;
            a.vy -= ny * imp;
            b.vx += nx * imp;
            b.vy += ny * imp;

            if (imp > 0.15) {
              if (!a.knocked) {
                a.knocked = true;
                a.standing = false;
                a.vz = Math.max(a.vz, imp * 0.42);
                a.vAngle = (Math.random() > 0.5 ? 1 : -1) * (4 + Math.random() * 6);
              }
              if (!b.knocked) {
                b.knocked = true;
                b.standing = false;
                b.vz = Math.max(b.vz, imp * 0.42);
                b.vAngle = (Math.random() > 0.5 ? 1 : -1) * (4 + Math.random() * 6);
              }
              const key = `${i}-${j}`;
              if (!hitPairs.has(key)) {
                hitPairs.add(key);
                sound.playPinHit(Math.min(1, imp / 1.15));
                spawnImpactSparks((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, 4);
              }
            }
          }
        }
      }
    }

    // تحديث حركة الدبابيس (بما في ذلك الارتداد العمودي 3D)
    for (const pin of pins) {
      if (!pin.active) continue;
      pin.x += pin.vx * dt;
      pin.y += pin.vy * dt;
      pin.vx *= Math.pow(0.92, dt * 60);
      pin.vy *= Math.pow(0.92, dt * 60);
      pin.angle += pin.vAngle * dt;
      pin.vAngle *= Math.pow(0.935, dt * 60);

      if (pin.z > 0 || pin.vz !== 0) {
        pin.z += pin.vz * dt;
        pin.vz -= 4.8 * dt; // جاذبية واقعية
        if (pin.z <= 0) {
          pin.z = 0;
          if (Math.abs(pin.vz) > 0.38) {
            pin.vz = -pin.vz * 0.32;
          } else {
            pin.vz = 0;
          }
        }
      }

      if (pin.knocked) {
        pin.fallProgress = Math.min(1, pin.fallProgress + dt * 3.9);
      }

      // إسقاط تلقائي إذا انزاح الدبوس كثيراً
      if (pin.standing && Math.hypot(pin.x - pin.homeX, pin.y - pin.homeY) > 0.055) {
        pin.knocked = true;
        pin.standing = false;
        pin.vAngle = (Math.random() > 0.5 ? 1 : -1) * 4;
      }

      // جدار خلفي
      if (pin.y > LANE.backWallY + 0.05) {
        pin.y = LANE.backWallY + 0.05;
        pin.vy *= -0.32;
        pin.vz = Math.max(pin.vz, 0.25);
      }
    }

    // إنهاء المحاكاة بعد سكون الكرة والدبابيس
    const ballDone = !ball.rolling || simTimer > 3.6;
    if (ballDone && simTimer > 1.45) {
      let maxPinSpeed = 0;
      for (const p of pins) {
        if (p.active) maxPinSpeed = Math.max(maxPinSpeed, Math.hypot(p.vx, p.vy));
      }
      if (maxPinSpeed < 0.09 || simTimer > 3.6) {
        simRunning = false;
        ball.rolling = false;
        sound.stopRoll();
        finalizeThrow();
      }
    }
  }

  function finalizeThrow() {
    if (rollReported) return;
    rollReported = true;

    const remainingStandingIds = pins
      .filter((p) => p.active && p.standing && !p.knocked)
      .map((p) => p.id);

    if (app.mode === 'local') {
      const prevSet = new Set(app.gameState.standingPins);
      const nextStanding = remainingStandingIds.filter((id) => prevSet.has(id));
      const knockedCount = prevSet.size - nextStanding.length;
      app.gameState.standingPins = nextStanding;
      const outcome = advanceLocalState(app.gameState, knockedCount);
      handleRollOutcome(knockedCount, outcome.eventType, outcome.resetPins);
    } else if (app.gameState && app.gameState.currentPlayer === app.playerIndex) {
      sendWs({
        type: 'throw_result',
        seq: app.activeThrowSeq,
        standingPins: remainingStandingIds,
      });
    }
  }

  // ==================== التحويل بين إحداثيات العالم والشاشة (Perspective) ====================
  function resizeCanvas() {
    const rect = dom.canvasContainer.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    viewW = Math.max(240, rect.width);
    viewH = Math.max(300, rect.height);
    dom.canvas.width = Math.round(viewW * dpr);
    dom.canvas.height = Math.round(viewH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    laneRect = {
      top: 14,
      bottom: viewH - 12,
      height: viewH - 26,
      width: Math.min(viewW - 22, 420),
    };
    laneRect.left = (viewW - laneRect.width) / 2;
    laneRect.right = laneRect.left + laneRect.width;
  }

  /**
   * إسقاط منظور ثلاثي الأبعاد خفيف يجعل المسار يبدو واقعياً على شاشة الآيفون العمودية.
   */
  function project(wx, wy) {
    const t = Math.max(0, Math.min(1.08, wy / LANE.worldMaxY));
    const depth = Math.pow(t, 0.86); // تضييق طبيعي نحو الأفق
    const perspScale = 1 - depth * 0.44;
    const halfSpan = (laneRect.width * 0.5) * perspScale;
    const sx = viewW * 0.5 + (wx / LANE.gutterHalfWidth) * halfSpan;
    const sy = laneRect.bottom - depth * laneRect.height;
    return { x: sx, y: sy, scale: perspScale };
  }

  function screenToWorldX(sx, wy) {
    const t = Math.max(0, Math.min(1, wy / LANE.worldMaxY));
    const depth = Math.pow(t, 0.86);
    const perspScale = 1 - depth * 0.44;
    const halfSpan = (laneRect.width * 0.5) * perspScale;
    return ((sx - viewW * 0.5) / halfSpan) * LANE.gutterHalfWidth;
  }

  // ==================== الرسم (Rendering) ====================
  function drawLane() {
    const bL = project(-LANE.gutterHalfWidth, 0);
    const bR = project(LANE.gutterHalfWidth, 0);
    const tL = project(-LANE.gutterHalfWidth, LANE.worldMaxY);
    const tR = project(LANE.gutterHalfWidth, LANE.worldMaxY);

    // ظل محيط المسار
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(bL.x - 16, bL.y + 8);
    ctx.lineTo(bR.x + 16, bR.y + 8);
    ctx.lineTo(tR.x + 8, tR.y - 6);
    ctx.lineTo(tL.x - 8, tL.y - 6);
    ctx.closePath();
    ctx.fillStyle = '#120c08';
    ctx.fill();

    // حواف خشبية نحاسية
    ctx.beginPath();
    ctx.moveTo(bL.x - 8, bL.y);
    ctx.lineTo(bR.x + 8, bR.y);
    ctx.lineTo(tR.x + 5, tR.y);
    ctx.lineTo(tL.x - 5, tL.y);
    ctx.closePath();
    const trimGrad = ctx.createLinearGradient(0, tL.y, 0, bL.y);
    trimGrad.addColorStop(0, '#5a3f22');
    trimGrad.addColorStop(0.5, '#8c6230');
    trimGrad.addColorStop(1, '#3d2817');
    ctx.fillStyle = trimGrad;
    ctx.fill();

    // المجرى الجانبي الداكن (Gutters)
    ctx.beginPath();
    ctx.moveTo(bL.x, bL.y);
    ctx.lineTo(bR.x, bR.y);
    ctx.lineTo(tR.x, tR.y);
    ctx.lineTo(tL.x, tL.y);
    ctx.closePath();
    const gutGrad = ctx.createLinearGradient(0, tL.y, 0, bL.y);
    gutGrad.addColorStop(0, '#0f0a07');
    gutGrad.addColorStop(1, '#261c15');
    ctx.fillStyle = gutGrad;
    ctx.fill();

    // سطح خشب المسار (Honey Maple Wood)
    const wBL = project(-LANE.halfWidth, 0);
    const wBR = project(LANE.halfWidth, 0);
    const wTL = project(-LANE.halfWidth, LANE.worldMaxY);
    const wTR = project(LANE.halfWidth, LANE.worldMaxY);

    // حواف معدنية داخلية تفصل المسار عن المجرى الجانبي
    ctx.strokeStyle = 'rgba(217, 164, 65, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(wBL.x - 1, wBL.y);
    ctx.lineTo(wTL.x - 1, wTL.y);
    ctx.moveTo(wBR.x + 1, wBR.y);
    ctx.lineTo(wTR.x + 1, wTR.y);
    ctx.stroke();

    // ألواح خشب القيقب المتبادلة (39 لوحاً مجمعة بصرياً إلى 18 لوحاً واقعياً)
    const planks = 18;
    const plankTones = ['#d9a252', '#cf9648', '#e1ad60', '#c88e42'];
    for (let i = 0; i < planks; i++) {
      const x1 = -LANE.halfWidth + (i / planks) * (LANE.halfWidth * 2);
      const x2 = -LANE.halfWidth + ((i + 1) / planks) * (LANE.halfWidth * 2);
      const pBL = project(x1, 0);
      const pBR = project(x2, 0);
      const pTR = project(x2, LANE.worldMaxY);
      const pTL = project(x1, LANE.worldMaxY);
      ctx.beginPath();
      ctx.moveTo(pBL.x, pBL.y);
      ctx.lineTo(pBR.x, pBR.y);
      ctx.lineTo(pTR.x, pTR.y);
      ctx.lineTo(pTL.x, pTL.y);
      ctx.closePath();
      ctx.fillStyle = plankTones[(i * 3 + (i % 2)) % plankTones.length];
      ctx.fill();
    }

    // تدرج عمق وإضاءة دافئة على طول المسار
    ctx.beginPath();
    ctx.moveTo(wBL.x, wBL.y);
    ctx.lineTo(wBR.x, wBR.y);
    ctx.lineTo(wTR.x, wTR.y);
    ctx.lineTo(wTL.x, wTL.y);
    ctx.closePath();
    const depthShade = ctx.createLinearGradient(0, wTL.y, 0, wBL.y);
    depthShade.addColorStop(0, 'rgba(38, 22, 8, 0.34)');
    depthShade.addColorStop(0.22, 'rgba(255, 240, 200, 0.14)');
    depthShade.addColorStop(0.55, 'rgba(255, 224, 160, 0.04)');
    depthShade.addColorStop(1, 'rgba(42, 22, 8, 0.24)');
    ctx.fillStyle = depthShade;
    ctx.fill();

    // خطوط فواصل ألواح الخشب الدقيقة
    ctx.strokeStyle = 'rgba(72, 38, 12, 0.18)';
    ctx.lineWidth = 0.9;
    for (let i = 1; i < planks; i++) {
      const wx = -LANE.halfWidth + (i / planks) * (LANE.halfWidth * 2);
      const p1 = project(wx, 0);
      const p2 = project(wx, LANE.worldMaxY);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }

    // لمعان طبقة الزيت والورنيش (Oil Pattern Sheen)
    const sheen = ctx.createLinearGradient(wTL.x, 0, wTR.x, 0);
    sheen.addColorStop(0, 'rgba(255, 244, 214, 0)');
    sheen.addColorStop(0.25, 'rgba(255, 244, 214, 0.07)');
    sheen.addColorStop(0.46, 'rgba(255, 250, 232, 0.24)');
    sheen.addColorStop(0.54, 'rgba(255, 250, 232, 0.24)');
    sheen.addColorStop(0.75, 'rgba(255, 244, 214, 0.07)');
    sheen.addColorStop(1, 'rgba(255, 244, 214, 0)');
    ctx.fillStyle = sheen;
    ctx.fill();

    // إضاءة كشاف علوي دافئ فوق منطقة الدبابيس
    const deckCenter = project(0, LANE.headPinY + 0.1);
    const spot = ctx.createRadialGradient(
      deckCenter.x, deckCenter.y - 12, 8,
      deckCenter.x, deckCenter.y, laneRect.width * 0.42
    );
    spot.addColorStop(0, 'rgba(255, 244, 206, 0.28)');
    spot.addColorStop(0.55, 'rgba(255, 224, 150, 0.08)');
    spot.addColorStop(1, 'rgba(255, 224, 150, 0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, viewW, viewH * 0.55);

    // خط الرمي (Foul Line)
    const fL = project(-LANE.halfWidth, LANE.foulLineY);
    const fR = project(LANE.halfWidth, LANE.foulLineY);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(fL.x, fL.y + 1);
    ctx.lineTo(fR.x, fR.y + 1);
    ctx.stroke();
    ctx.strokeStyle = '#c83e37';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(fL.x, fL.y);
    ctx.lineTo(fR.x, fR.y);
    ctx.stroke();

    // نقاط البداية (Approach dots)
    ctx.fillStyle = '#3b210e';
    for (let i = -3; i <= 3; i++) {
      const dp = project(i * 0.11, 0.18);
      ctx.beginPath();
      ctx.arc(dp.x, dp.y, 2.7 * dp.scale, 0, Math.PI * 2);
      ctx.fill();
    }

    // أسهم التوجيه السبعة (Target Arrows)
    ctx.fillStyle = 'rgba(58, 30, 10, 0.82)';
    for (let i = -3; i <= 3; i++) {
      const wx = i * 0.1;
      const wy = LANE.arrowsY - Math.abs(i) * 0.035;
      const tip = project(wx, wy + 0.082);
      const left = project(wx - 0.023, wy);
      const right = project(wx + 0.023, wy);
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(left.x, left.y);
      ctx.lineTo(right.x, right.y);
      ctx.closePath();
      ctx.fill();
    }

    // صندوق الدبابيس الخلفي (Pit dark hood)
    const pBL = project(-LANE.gutterHalfWidth, LANE.backWallY);
    const pBR = project(LANE.gutterHalfWidth, LANE.backWallY);
    const hoodGrad = ctx.createLinearGradient(0, tL.y - 6, 0, pBL.y);
    hoodGrad.addColorStop(0, '#0a0705');
    hoodGrad.addColorStop(1, '#1d140e');
    ctx.fillStyle = hoodGrad;
    ctx.beginPath();
    ctx.moveTo(pBL.x, pBL.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.lineTo(tR.x, tR.y - 4);
    ctx.lineTo(tL.x, tL.y - 4);
    ctx.closePath();
    ctx.fill();

    // شريط إضاءة ذهبي دافئ في العمق
    ctx.strokeStyle = 'rgba(233, 185, 86, 0.78)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pBL.x, pBL.y);
    ctx.lineTo(pBR.x, pBR.y);
    ctx.stroke();

    ctx.restore();
  }

  function drawAimGuide() {
    const s = app.gameState;
    if (!s || s.phase !== 'aiming' || simRunning) return;

    const showLocal = app.isMyTurn();
    const showRemote = !showLocal && remoteAim.active;
    if (!showLocal && !showRemote) return;

    const startX = showLocal ? aim.startX : remoteAim.startX;
    const angle = showLocal ? aim.angle : remoteAim.angle;
    const spin = showLocal ? aim.spinPreset : remoteAim.spin;

    ctx.save();
    const steps = 16;
    const activeColor = s.players[s.currentPlayer]?.color || '#d9a441';
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const dist = t * 1.65;
      const wx = startX + Math.sin(angle) * dist + spin * Math.pow(t, 2.2) * 0.28;
      const wy = LANE.ballStartY + Math.cos(angle) * dist;
      if (wy > LANE.backWallY) break;
      const pt = project(wx, wy);
      const r = (2.2 + (1 - t) * 2.8) * pt.scale;
      ctx.fillStyle = showLocal ? `rgba(255, 248, 224, ${0.85 - t * 0.65})` : `${activeColor}88`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPins() {
    // رسم الدبابيس من الخلف للأمام لترتيب العمق
    const sorted = [...pins].filter((p) => p.active).sort((a, b) => b.y - a.y);

    for (const pin of sorted) {
      const p = project(pin.x, pin.y);
      const s = p.scale;
      const pinH = 46 * s;
      const bodyW = 11.8 * s;
      const liftPx = (pin.z || 0) * 62 * s;

      // انعكاس خافت للدبوس على الخشب المصقول (للدبابيس الواقفة أو القريبة من الأرض)
      if (!pin.knocked || pin.z < 0.08) {
        ctx.save();
        ctx.translate(p.x, p.y + 2 * s);
        ctx.globalAlpha = pin.knocked ? 0.08 : 0.16;
        ctx.scale(1, -0.38);
        ctx.beginPath();
        ctx.ellipse(0, -pinH * 0.45, bodyW * 0.72, pinH * 0.48, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#fff9ec';
        ctx.fill();
        ctx.restore();
      }

      // ظل الدبوس الواقعي (يبعد ويضعف كلما ارتفع الدبوس في الهواء)
      ctx.save();
      ctx.translate(p.x, p.y);
      const shadowScale = Math.max(0.5, 1 - (pin.z || 0) * 0.65);
      ctx.fillStyle = `rgba(0, 0, 0, ${0.32 * shadowScale})`;
      ctx.beginPath();
      ctx.ellipse((pin.z || 0) * 14 * s, 2 * s, bodyW * 1.12 * shadowScale, 4.8 * s * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(p.x, p.y - liftPx);

      // إمالة ودوران الدبوس عند السقوط
      const fallTilt = pin.fallProgress * 1.42;
      ctx.rotate(pin.angle * 0.25 + (pin.knocked ? (pin.vAngle >= 0 ? fallTilt : -fallTilt) : 0));
      const heightFactor = 1 - pin.fallProgress * 0.34;
      ctx.scale(1, heightFactor);

      // جسم الدبوس الأبيض المصقول
      ctx.beginPath();
      ctx.moveTo(-bodyW * 0.55, 0);
      ctx.quadraticCurveTo(-bodyW * 0.98, -pinH * 0.32, -bodyW * 0.35, -pinH * 0.66);
      ctx.quadraticCurveTo(-bodyW * 0.5, -pinH * 0.94, 0, -pinH);
      ctx.quadraticCurveTo(bodyW * 0.5, -pinH * 0.94, bodyW * 0.35, -pinH * 0.66);
      ctx.quadraticCurveTo(bodyW * 0.98, -pinH * 0.32, bodyW * 0.55, 0);
      ctx.closePath();

      const grad = ctx.createLinearGradient(-bodyW, 0, bodyW, 0);
      grad.addColorStop(0, '#c3b9aa');
      grad.addColorStop(0.28, '#fffef9');
      grad.addColorStop(0.58, '#f5eee4');
      grad.addColorStop(1, '#a99f91');
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(54, 34, 16, 0.28)';
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // لمعة علوية بيضاء ناعمة
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.ellipse(-bodyW * 0.22, -pinH * 0.42, bodyW * 0.16, pinH * 0.24, -0.06, 0, Math.PI * 2);
      ctx.fill();

      // الشريط الأحمر الكلاسيكي حول الرقبة
      ctx.strokeStyle = '#c83e37';
      ctx.lineWidth = 2.9 * s;
      ctx.beginPath();
      ctx.moveTo(-bodyW * 0.37, -pinH * 0.66);
      ctx.lineTo(bodyW * 0.37, -pinH * 0.66);
      ctx.stroke();

      ctx.strokeStyle = '#a82d27';
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.moveTo(-bodyW * 0.41, -pinH * 0.56);
      ctx.lineTo(bodyW * 0.41, -pinH * 0.56);
      ctx.stroke();

      ctx.restore();
    }
  }

  function drawBallTrail() {
    if (ballTrail.length === 0 || ball.hidden) return;
    ctx.save();
    for (const pt of ballTrail) {
      const p = project(pt.x, pt.y);
      const r = (LANE.ballRadius / LANE.gutterHalfWidth) * (laneRect.width * 0.5) * p.scale * 0.85;
      ctx.fillStyle = ball.color;
      ctx.globalAlpha = pt.life * 0.22;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + r * 0.22, r * 0.82, r * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawBall() {
    if (ball.hidden) return;
    const p = project(ball.x, ball.y);
    const r = (LANE.ballRadius / LANE.gutterHalfWidth) * (laneRect.width * 0.5) * p.scale * 1.14;

    ctx.save();
    ctx.translate(p.x, p.y);

    // انعكاس الكرة على الخشب المصقول
    ctx.save();
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = ball.color;
    ctx.beginPath();
    ctx.ellipse(0, r * 0.96, r * 0.72, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // ظل الكرة
    ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
    ctx.beginPath();
    ctx.ellipse(2 * p.scale, r * 0.72, r * 0.98, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // جسم الكرة اللامع (رخامي متدرج)
    const grad = ctx.createRadialGradient(-r * 0.34, -r * 0.36, r * 0.08, 0, 0, r);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.86)');
    grad.addColorStop(0.22, ball.color);
    grad.addColorStop(0.78, ball.color);
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.85)');

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // تموجات لؤلؤية خفيفة داخل الكرة + ثقوب الأصابع الدوارة
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.clip();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = Math.max(1.5, r * 0.12);
    ctx.beginPath();
    ctx.arc(-r * 0.2 + Math.sin(ball.rollRot * 0.4) * r * 0.18, r * 0.15, r * 0.62, 0.4, 2.2);
    ctx.stroke();

    const holeOffsetY = Math.sin(ball.rollRot) * r * 0.56;
    const holeOffsetX = Math.sin(ball.rollRot * 0.5) * ball.spin * r * 0.25;
    const holeVis = Math.cos(ball.rollRot);
    if (holeVis > -0.35) {
      ctx.fillStyle = 'rgba(10, 6, 4, 0.78)';
      const hr = Math.max(1.9, r * 0.115);
      ctx.beginPath();
      ctx.arc(-r * 0.16 + holeOffsetX, -r * 0.22 + holeOffsetY * 0.45, hr, 0, Math.PI * 2);
      ctx.arc(r * 0.16 + holeOffsetX, -r * 0.22 + holeOffsetY * 0.45, hr, 0, Math.PI * 2);
      ctx.arc(holeOffsetX, r * 0.08 + holeOffsetY * 0.45, hr * 1.18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // بريق الإضاءة العلوية المقوّس
    ctx.fillStyle = 'rgba(255, 252, 240, 0.48)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.34, -r * 0.38, r * 0.26, r * 0.13, -0.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawSweepBar() {
    if (!sweep.active) return;
    const wy = LANE.backWallY - sweep.y * 0.58;
    const l = project(-LANE.halfWidth - 0.04, wy);
    const r = project(LANE.halfWidth + 0.04, wy);

    ctx.save();
    // ظل ذراع التنظيف
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(l.x, l.y + 8, r.x - l.x, 8);
    // جسم الذراع المعدني
    const barGrad = ctx.createLinearGradient(0, l.y - 12, 0, l.y + 8);
    barGrad.addColorStop(0, '#3a2d22');
    barGrad.addColorStop(0.5, '#1d1510');
    barGrad.addColorStop(1, '#4b3828');
    ctx.fillStyle = barGrad;
    ctx.strokeStyle = '#d9a441';
    ctx.lineWidth = 2;
    ctx.fillRect(l.x, l.y - 12, r.x - l.x, 20);
    ctx.strokeRect(l.x, l.y - 12, r.x - l.x, 20);
    ctx.restore();
  }

  function drawSparks() {
    for (const sp of sparks) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, sp.life / sp.maxLife);
      ctx.fillStyle = '#ffe299';
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawConfetti() {
    for (const c of confetti) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = c.color;
      ctx.globalAlpha = Math.max(0, Math.min(1, c.life));
      ctx.fillRect(-c.size / 2, -c.size / 3, c.size, c.size * 0.65);
      ctx.restore();
    }
  }

  function renderFrame() {
    ctx.clearRect(0, 0, viewW, viewH);
    ctx.save();
    if (shakeTime > 0) {
      const sx = (Math.random() - 0.5) * shakeIntensity * 2;
      const sy = (Math.random() - 0.5) * shakeIntensity * 2;
      ctx.translate(sx, sy);
    }
    drawLane();
    drawAimGuide();
    drawPins();
    drawSweepBar();
    drawBallTrail();
    drawBall();
    drawSparks();
    ctx.restore();
    drawConfetti();
  }

  function loop(now) {
    const dt = Math.min(0.033, Math.max(0.001, (now - lastFrameTime) / 1000));
    lastFrameTime = now;
    if (app.inGame) {
      stepPhysics(dt);
      renderFrame();
    }
    requestAnimationFrame(loop);
  }

  // ==================== تفاعل اللمس والسحب على الآيفون ====================
  function getCanvasPos(ev) {
    const rect = dom.canvas.getBoundingClientRect();
    return { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
  }

  function emitAimPreview(dragging) {
    if (app.mode !== 'online' || !app.isMyTurn()) return;
    const now = performance.now();
    if (dragging && now - aim.lastPreviewSend < 45) return;
    aim.lastPreviewSend = now;
    sendWs({
      type: 'aim_preview',
      startX: aim.startX / (LANE.halfWidth * 0.78),
      angle: aim.angle,
      spin: aim.spinPreset,
      dragging,
    });
  }

  dom.canvas.addEventListener('pointerdown', (ev) => {
    sound.unlock();
    if (!app.isMyTurn() || simRunning) return;
    ev.preventDefault();
    dom.canvas.setPointerCapture(ev.pointerId);

    const pos = getCanvasPos(ev);
    aim.dragging = true;
    aim.pointerId = ev.pointerId;
    aim.dragOriginX = pos.x;
    aim.dragOriginY = pos.y;
    aim.dragCurrX = pos.x;
    aim.dragCurrY = pos.y;
    aim.dragMode = 'position';
    aim.samples = [{ x: pos.x, y: pos.y, t: performance.now() }];
  });

  dom.canvas.addEventListener('pointermove', (ev) => {
    if (!aim.dragging || ev.pointerId !== aim.pointerId) return;
    ev.preventDefault();

    const pos = getCanvasPos(ev);
    aim.dragCurrX = pos.x;
    aim.dragCurrY = pos.y;
    const dx = pos.x - aim.dragOriginX;
    const dy = aim.dragOriginY - pos.y; // موجب عند السحب للأعلى

    const now = performance.now();
    aim.samples.push({ x: pos.x, y: pos.y, t: now });
    if (aim.samples.length > 8) aim.samples.shift();

    if (dy > 24) {
      // وضع التوجيه والرمي
      aim.dragMode = 'swipe';
      const rawAngle = Math.atan2(dx, Math.max(40, dy));
      aim.angle = Math.max(-0.4, Math.min(0.4, rawAngle));
    } else {
      // وضع تحريك الكرة أفقياً
      aim.dragMode = 'position';
      const wx = screenToWorldX(pos.x, LANE.ballStartY);
      const maxX = LANE.halfWidth * 0.76;
      aim.startX = Math.max(-maxX, Math.min(maxX, wx));
      ball.x = aim.startX;
      aim.angle = 0;
    }

    emitAimPreview(true);
  });

  function finishPointer(ev) {
    if (!aim.dragging || ev.pointerId !== aim.pointerId) return;
    aim.dragging = false;
    aim.pointerId = null;

    const dy = aim.dragOriginY - aim.dragCurrY;
    const dx = aim.dragCurrX - aim.dragOriginX;

    if (dy > 38 && app.isMyTurn() && !simRunning) {
      // حساب سرعة السحب من آخر عينات اللمس
      let speedNorm = Math.min(1, dy / 190);
      if (aim.samples.length >= 2) {
        const first = aim.samples[0];
        const last = aim.samples[aim.samples.length - 1];
        const dt = Math.max(16, last.t - first.t) / 1000;
        const vyPx = (first.y - last.y) / dt;
        speedNorm = Math.max(speedNorm, Math.min(1, vyPx / 1100));
      }
      const speed = Math.max(0.38, Math.min(1, 0.36 + speedNorm * 0.64));
      const angle = Math.max(-0.4, Math.min(0.4, Math.atan2(dx, Math.max(55, dy))));

      const throwPayload = {
        startX: aim.startX / (LANE.halfWidth * 0.78),
        angle,
        speed,
        spin: aim.spinPreset,
      };

      if (app.mode === 'local') {
        app.activeThrowSeq = ++app.rollSeqLocal;
        launchThrow({
          ...throwPayload,
          seq: app.activeThrowSeq,
          playerIndex: app.gameState.currentPlayer,
          standingPins: [...app.gameState.standingPins],
        });
      } else {
        sendWs({
          type: 'throw_ball',
          ...throwPayload,
        });
      }
    } else {
      aim.angle = 0;
      emitAimPreview(false);
    }
  }

  dom.canvas.addEventListener('pointerup', finishPointer);
  dom.canvas.addEventListener('pointercancel', finishPointer);

  // ==================== أحداث الأزرار والنماذج ====================
  dom.colorPicker.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.color-swatch');
    if (!btn) return;
    dom.colorPicker.querySelectorAll('.color-swatch').forEach((el) => el.classList.remove('selected'));
    btn.classList.add('selected');
    app.selectedColor = btn.dataset.color;
  });

  dom.btnCreateRoom.addEventListener('click', () => {
    sound.unlock();
    hideLobbyError();
    const name = dom.nameInput.value.trim() || 'اللاعب 1';
    localStorage.setItem('bowling_player_name', name);

    if (app.transport === 'p2p') {
      createP2PRoom(name, app.selectedColor);
      return;
    }
    if (!app.wsConnected) {
      showLobbyError('غير متصل بالخادم بعد. جرب اللعب على نفس الهاتف أو انتظر قليلاً.');
      return;
    }
    sendWs({ type: 'create_room', name, color: app.selectedColor });
  });

  dom.btnJoinRoom.addEventListener('click', () => {
    sound.unlock();
    hideLobbyError();
    const code = dom.roomCodeInput.value.trim();
    if (!/^\d{4}$/.test(code)) {
      showLobbyError('أدخل رمز غرفة صحيح مكوّن من 4 أرقام.');
      return;
    }
    const name = dom.nameInput.value.trim() || 'اللاعب 2';
    localStorage.setItem('bowling_player_name', name);

    if (app.transport === 'p2p') {
      joinP2PRoom(code, name, app.selectedColor);
      return;
    }
    if (!app.wsConnected) {
      showLobbyError('غير متصل بالخادم بعد.');
      return;
    }
    sendWs({ type: 'join_room', roomCode: code, name, color: app.selectedColor });
  });

  dom.btnLocalMode.addEventListener('click', () => {
    sound.unlock();
    hideLobbyError();
    const name = dom.nameInput.value.trim() || 'اللاعب 1';
    app.mode = 'local';
    app.playerIndex = 0;
    app.roomCode = null;
    app.gameState = createLocalGameState(name, app.selectedColor);
    enterGameScreen();
    syncPinsFromState(true);
    resetBallForAim();
    updateHUD();
  });

  dom.btnLeaveGame.addEventListener('click', () => {
    cleanupPeer();
    returnToLobby();
  });

  dom.btnSoundToggle.addEventListener('click', () => {
    sound.unlock();
    const on = sound.toggle();
    dom.btnSoundToggle.textContent = on ? '🔊' : '🔇';
  });

  dom.btnScorecard.addEventListener('click', () => {
    renderScorecardModal();
    dom.scorecardModal.classList.remove('hidden');
  });

  dom.btnCloseScorecard.addEventListener('click', () => {
    dom.scorecardModal.classList.add('hidden');
  });

  dom.scorecardBackdrop.addEventListener('click', () => {
    dom.scorecardModal.classList.add('hidden');
  });

  dom.btnCopyLink.addEventListener('click', () => {
    const shareUrl = getShareUrl();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        showToast('تم نسخ رابط الغرفة! أرسله لشريكك ✅');
      }).catch(() => showToast(shareUrl));
    } else {
      showToast(shareUrl);
    }
  });

  dom.btnShareLink.addEventListener('click', () => {
    const shareUrl = getShareUrl();
    if (navigator.share) {
      navigator.share({
        title: 'بولينق لشخصين 🎳',
        text: `انضم معي إلى لعبة البولينق! رمز الغرفة: ${app.roomCode}`,
        url: shareUrl,
      }).catch(() => {});
    }
  });

  dom.spinButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      dom.spinButtons.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      aim.spinPreset = Number(btn.dataset.spin) || 0;
      emitAimPreview(false);
    });
  });

  dom.emojiButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const emoji = btn.dataset.emoji;
      if (app.mode === 'local') {
        spawnFloatingEmoji(emoji);
      } else {
        sendWs({ type: 'quick_emoji', emoji });
      }
    });
  });

  dom.btnRematch.addEventListener('click', () => {
    dom.gameoverModal.classList.add('hidden');
    if (app.mode === 'local') {
      const p0 = app.gameState.players[0];
      const p1 = app.gameState.players[1];
      app.gameState = createLocalGameState(p0.name, p0.color);
      app.gameState.players[1].name = p1.name;
      app.gameState.players[1].color = p1.color;
      syncPinsFromState(true);
      resetBallForAim();
      updateHUD();
    } else {
      sendWs({ type: 'rematch' });
    }
  });

  dom.btnGameoverScorecard.addEventListener('click', () => {
    renderScorecardModal();
    dom.scorecardModal.classList.remove('hidden');
  });

  dom.btnGameoverHome.addEventListener('click', () => {
    returnToLobby();
  });

  window.addEventListener('resize', () => {
    if (app.inGame) resizeCanvas();
  });

  // ==================== التهيئة الأولية ====================
  const savedName = localStorage.getItem('bowling_player_name');
  if (savedName) dom.nameInput.value = savedName;

  const params = new URLSearchParams(window.location.search);
  const roomFromUrl = params.get('room');
  if (roomFromUrl && /^\d{4}$/.test(roomFromUrl)) {
    dom.roomCodeInput.value = roomFromUrl;
  }

  initTransport();
  resizeCanvas();
  requestAnimationFrame(loop);
})();
