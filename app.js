/* Media Deck (GIF + MP4 + YouTube) */
(() => {
  'use strict';

  // Elements
  const leftCue = document.getElementById('leftCue');
  const bottomCue = document.getElementById('bottomCue');

  const leftPanel = document.getElementById('leftPanel');
  const bottomPanel = document.getElementById('bottomPanel');
  const closeLeft = document.getElementById('closeLeft');
  const closeBottom = document.getElementById('closeBottom');

  const addFilesBtn = document.getElementById('addFilesBtn');
  const fileInput = document.getElementById('fileInput');
  const addLinkBtn = document.getElementById('addLinkBtn');
  const linkInput = document.getElementById('linkInput');
  const confirmLinkBtn = document.getElementById('confirmLinkBtn');
  const clearPlaylistBtn = document.getElementById('clearPlaylistBtn');
  const dropZone = document.getElementById('dropZone');
  const mediaListEl = document.getElementById('mediaList');

  const viewer = document.getElementById('viewer');
  const emptyState = document.getElementById('emptyState');
  const emptyTitle = document.getElementById('emptyTitle');
  const emptySubtitle = document.getElementById('emptySubtitle');
  const startBtn = document.getElementById('startBtn');

  const videoPlayer = document.getElementById('videoPlayer');
  const gifPlayer = document.getElementById('gifPlayer');

  const ytWrapper = document.getElementById('ytWrapper');
  const ytMount = document.getElementById('ytPlayer');

  const fxCanvas = document.getElementById('fxCanvas');
  const fxToast = document.getElementById('fxToast');

  const floatingLayer = document.getElementById('floatingLayer');

  const liminalOverlay = document.getElementById('liminalOverlay');
  const liminalCanvas = document.getElementById('liminalCanvas');

  const highlightInput = document.getElementById('highlightInput');
  const addHighlightBtn = document.getElementById('addHighlightBtn');
  const toggleFloatBtn = document.getElementById('toggleFloatBtn');
  const clearHighlightsBtn = document.getElementById('clearHighlightsBtn');
  const highlightsListEl = document.getElementById('highlightsList');

  // State
  /**
   * @type {Array<{
   *   id:string,
   *   type:'gif'|'video'|'youtube',
   *   name:string,
   *   size:number,
   *   skip?:boolean,
   *   file?:File,
   *   durationSec?:number,
   *   youtubeId?:string,
   *   youtubeUrl?:string,
   *   mute?:boolean
   * }>} */
  let playlist = [];
  let currentIndex = -1;

  let userStarted = false;
  let deckRunning = false;

  let gifTimer = null;
  let gifStartTs = 0;
  let gifRemainingMs = 0;

  let currentObjectURL = null;

  // YouTube (iframe API) state
  let ytApiStatus = 'idle'; // 'idle' | 'loading' | 'ready' | 'failed'
  let ytPlayer = null;
  let ytPlayerReady = false;
  let ytCurrentVideoId = '';
  let ytPendingLoad = null; // { videoId: string, mute: boolean }

  // FX state (number hotkeys)
  // 1: Deepfry (filter)
  // 2: Glitch (filter)
  // 3: Planes (interactive overlay - drag)
  // 4: Glitter trail (interactive overlay - move)
  // 5: Fireworks (interactive overlay - click)
  // 6: Noir grain (filter + animated film grain)
  // 7: CRT/VHS (filter + scanlines + subtle noise)
  // 8: Ripples (interactive overlay - click)
  // 9: Confetti cannon (interactive overlay - click/drag)
  // 0: Clear / escape
  let fxMode = 0;
  let fxInitialized = false;
  let fxRAF = 0;
  let fxLastTs = 0;

  // FX particles
  let fxPlanes = [];
  let fxGlitter = [];
  let fxFireworks = [];
  let fxRipples = [];
  let fxConfetti = [];

  let fxSpraying = false;

  // Film grain (small offscreen noise buffer scaled up)
  const grain = {
    canvas: document.createElement('canvas'),
    ctx: null,
    w: 140,
    h: 140,
    last: 0
  };
  grain.canvas.width = grain.w;
  grain.canvas.height = grain.h;

  // FX interaction
  let fxDragStart = null; // {x,y}
  let fxDragNow = null;   // {x,y}
  let fxLastPointer = null; // {x,y}
  let fxToastTimer = null;

  // Highlights state (persistent)
  const HIGHLIGHTS_KEY = 'mediaDeckHighlights_v1';
  /** @type {string[]} */
  let highlights = [];
  let floatPaused = false;
  let floatTimeout = null;

  // Liminal state
  let liminalActive = false;
  let liminalRAF = 0;
  let liminalInitialized = false;
  let planes = [];
  let lastFrameTs = 0;

  let dragStart = null; // {x,y}
  let dragNow = null;   // {x,y}

  const palette = [
    '#6b39ff', // purple
    '#5b86ff', // blue
    '#ff8a2a', // orange
    '#3dcab6', // teal
    '#ffd23f', // yellow
    '#ff6fb1'  // pink
  ];

  // Utilities
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const bytesToNice = (bytes) => {
    if (!Number.isFinite(bytes)) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let v = bytes;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
  };
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

  function parseYouTubeId(input) {
    const raw = (input || '').trim();
    if (!raw) return '';

    // Accept bare video IDs
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;

    // Try URL forms
    let url;
    try {
      // Add scheme if the user pasted without it
      if (!/^https?:\/\//i.test(raw)) {
        url = new URL('https://' + raw);
      } else {
        url = new URL(raw);
      }
    } catch (_) {
      return '';
    }

    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    // youtu.be/<id>
    if (host === 'youtu.be') {
      const id = (url.pathname || '').split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
    }

    // youtube.com/watch?v=<id>
    if (host.endsWith('youtube.com')) {
      const p = (url.pathname || '').toLowerCase();
      const v = url.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;

      // /embed/<id>, /shorts/<id>, /live/<id>
      const parts = (url.pathname || '').split('/').filter(Boolean);
      const idx = parts.findIndex(seg => ['embed', 'shorts', 'live'].includes(seg.toLowerCase()));
      if (idx >= 0 && parts[idx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[idx + 1])) return parts[idx + 1];

      // sometimes the id is the first segment
      if (parts[0] && /^[a-zA-Z0-9_-]{11}$/.test(parts[0])) return parts[0];
    }

    return '';
  }

  function ensureYouTubeApi() {
    if (ytApiStatus === 'ready' || ytApiStatus === 'loading') return;
    if (ytApiStatus === 'failed') return;

    // If the API is already present, treat it as ready.
    if (window.YT && typeof window.YT.Player === 'function') {
      ytApiStatus = 'ready';
      return;
    }

    ytApiStatus = 'loading';

    // Provide the global callback expected by the API.
    window.onYouTubeIframeAPIReady = () => {
      ytApiStatus = 'ready';
      // If something tried to load before the API was ready, do it now.
      if (ytPendingLoad && ytPendingLoad.videoId) {
        const p = { ...ytPendingLoad };
        ytPendingLoad = null;
        playYouTubeById(p.videoId, p.mute);
      }
    };

    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => {
      ytApiStatus = 'failed';
      showFxToast('YouTube API failed to load');
    };
    document.head.appendChild(s);
  }

  function ensureYouTubePlayer(initialVideoId) {
    if (ytPlayer || ytApiStatus !== 'ready') return;
    // Create a player instance mounted into #ytPlayer.
    try {
      ytPlayerReady = false;
      const vars = {
        autoplay: 0,
        playsinline: 1,
        controls: 1,
        rel: 0,
        modestbranding: 1,
        iv_load_policy: 3,
      };
      const origin = (window.location && window.location.origin && window.location.origin !== 'null') ? window.location.origin : '';
      if (origin) vars.origin = origin;

      const initial = (typeof initialVideoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(initialVideoId)) ? initialVideoId : 'M7lc1UVf-VE';

      ytPlayer = new window.YT.Player(ytMount, {
        width: '100%',
        height: '100%',
        videoId: initial,
        playerVars: vars,
        events: {
          onReady: (e) => {
            ytPlayerReady = true;
            // Apply a stricter referrer policy (helps some setups avoid embed errors)
            try {
              const iframe = ytPlayer?.getIframe?.();
              if (iframe) {
                iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
                iframe.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
              }
            } catch (_) {}

            // If something queued a load before the player was ready, handle it now.
            if (ytPendingLoad && ytPendingLoad.videoId) {
              const p = { ...ytPendingLoad };
              ytPendingLoad = null;
              playYouTubeById(p.videoId, p.mute);
            }
          },
          onStateChange: (e) => {
            if (liminalActive) return;
            // 0 = ENDED
            if (e && e.data === 0) {
              next();
            }
          },
          onError: (e) => {
            // Common YouTube errors: 2, 5, 100, 101, 150
            const code = e?.data;
            showFxToast(`YouTube error ${code || ''}`.trim());
            // Fail fast to keep the deck moving
            window.setTimeout(() => {
              if (!liminalActive) next();
            }, 350);
          }
        }
      });
    } catch (_) {
      ytPlayer = null;
    }
  }

  function playYouTubeById(videoId, mute) {
    if (!videoId) return;
    ensureYouTubeApi();
    if (ytApiStatus !== 'ready') {
      ytPendingLoad = { videoId, mute: !!mute };
      return;
    }
    ensureYouTubePlayer(videoId);
    if (!ytPlayer) {
      showFxToast('YouTube player unavailable');
      return;
    }

    // If the player exists but isn't ready yet, queue it.
    if (!ytPlayerReady) {
      ytPendingLoad = { videoId, mute: !!mute };
      return;
    }

    ytCurrentVideoId = videoId;
    try {
      // Load & play (always starts from the beginning)
      try { if (mute) ytPlayer.mute(); else ytPlayer.unMute(); } catch (_) {}
      ytPlayer.loadVideoById({ videoId });
      if (typeof ytPlayer.playVideo === 'function') ytPlayer.playVideo();
    } catch (_) {
      // If anything goes wrong, keep the deck moving.
      window.setTimeout(() => {
        if (!liminalActive) next();
      }, 350);
    }
  }

  function focusViewer() {
    try { viewer.focus({ preventScroll: true }); } catch (_) {
      try { viewer.focus(); } catch (_) {}
    }
  }

  function viewerHasFocus() {
    return document.activeElement === viewer;
  }

  function playableCount() {
    return playlist.reduce((acc, it) => acc + (!it.skip ? 1 : 0), 0);
  }

  function findFirstPlayableIndex() {
    for (let i = 0; i < playlist.length; i++) {
      if (!playlist[i].skip) return i;
    }
    return -1;
  }

  function findNextPlayableIndex(fromIndex, dir) {
    if (playlist.length === 0) return -1;
    // If fromIndex is invalid, start from a synthetic index
    const base = (Number.isInteger(fromIndex) && fromIndex >= 0) ? fromIndex : (dir > 0 ? -1 : 0);
    for (let step = 1; step <= playlist.length; step++) {
      const idx = (base + dir * step + playlist.length) % playlist.length;
      if (!playlist[idx].skip) return idx;
    }
    return -1;
  }

  function isEditableTarget(el) {
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || el.isContentEditable;
  }

  function showFxToast(text) {
    fxToast.textContent = text;
    fxToast.classList.add('show');
    if (fxToastTimer) {
      clearTimeout(fxToastTimer);
      fxToastTimer = null;
    }
    fxToastTimer = setTimeout(() => {
      fxToast.classList.remove('show');
      fxToastTimer = null;
    }, 1500);
  }

  function stopCurrentObjectURL() {
    if (currentObjectURL) {
      try { URL.revokeObjectURL(currentObjectURL); } catch (_) {}
      currentObjectURL = null;
    }
  }

  function clearGifTimer() {
    if (gifTimer) {
      clearTimeout(gifTimer);
      gifTimer = null;
    }
  }

  function hideAllMedia() {
    videoPlayer.style.display = 'none';
    gifPlayer.style.display = 'none';
    ytWrapper.style.display = 'none';
    ytWrapper.setAttribute('aria-hidden', 'true');
  }

  function updateEmptyState() {
    const DEFAULT_TITLE = 'Media Deck';
    const DEFAULT_SUBTITLE = 'Add GIF/MP4 files, or paste a YouTube link from the left cue.';

    const hasAny = playlist.length > 0;
    const playable = playableCount();

    if (!userStarted) {
      emptyTitle.textContent = DEFAULT_TITLE;
      emptySubtitle.textContent = DEFAULT_SUBTITLE;
      emptyState.style.display = 'grid';
      startBtn.style.display = 'inline-block';
      return;
    }

    // userStarted
    if (!hasAny) {
      emptyTitle.textContent = DEFAULT_TITLE;
      emptySubtitle.textContent = DEFAULT_SUBTITLE;
      emptyState.style.display = 'grid';
      startBtn.style.display = 'none';
      return;
    }

    if (playable === 0) {
      emptyTitle.textContent = 'All cues are skipped';
      emptySubtitle.textContent = 'Turn off Skip on at least one item to play.';
      emptyState.style.display = 'grid';
      startBtn.style.display = 'none';
      return;
    }

    emptyState.style.display = 'none';
  }

  // Panel toggles
  function toggleLeftPanel(force) {
    const open = (typeof force === 'boolean') ? force : !leftPanel.classList.contains('open');
    leftPanel.classList.toggle('open', open);
  }
  function toggleBottomPanel(force) {
    const open = (typeof force === 'boolean') ? force : !bottomPanel.classList.contains('open');
    bottomPanel.classList.toggle('open', open);
  }

  leftCue.addEventListener('click', () => toggleLeftPanel());
  bottomCue.addEventListener('click', () => toggleBottomPanel());
  closeLeft.addEventListener('click', () => toggleLeftPanel(false));
  closeBottom.addEventListener('click', () => toggleBottomPanel(false));

  // FX (1-9)
  // Triggered by typing a number key (not while in an input/textarea).
  // Tip: click the viewer once so it captures keyboard focus.
  function fxModeNeedsCanvasLoop(mode) {
    return mode === 3 || mode === 4 || mode === 5 || mode === 6 || mode === 7 || mode === 8 || mode === 9;
  }

  function fxModeIsInteractive(mode) {
    return mode === 3 || mode === 4 || mode === 5 || mode === 8 || mode === 9;
  }

  function setFxMode(n) {
    const next = (fxMode === n) ? 0 : n;
    fxMode = next;

    // Clear classes
    viewer.classList.remove('fx-deepfry', 'fx-glitch', 'fx-noir', 'fx-crt', 'fx-interactive');

    // Stop any FX drawing by default
    stopFxLoop();
    clearFxCanvas();
    fxPlanes = [];
    fxGlitter = [];
    fxFireworks = [];
    fxRipples = [];
    fxConfetti = [];
    fxSpraying = false;
    fxDragStart = null;
    fxDragNow = null;
    fxLastPointer = null;

    if (fxMode === 0) {
      showFxToast('FX off (Backspace = escape)');
      return;
    }

    if (fxMode === 1) {
      viewer.classList.add('fx-deepfry');
      showFxToast('1: Deepfry');
      return;
    }

    if (fxMode === 2) {
      viewer.classList.add('fx-glitch');
      showFxToast('2: Glitch');
      return;
    }

    if (fxMode === 6) {
      viewer.classList.add('fx-noir');
      initFxIfNeeded();
      startFxLoop();
      showFxToast('6: Noir grain');
      return;
    }

    if (fxMode === 7) {
      viewer.classList.add('fx-crt');
      initFxIfNeeded();
      startFxLoop();
      showFxToast('7: CRT/VHS');
      return;
    }

    // Interactive modes (3,4,5,8,9)
    if (fxModeIsInteractive(fxMode)) {
      viewer.classList.add('fx-interactive');
      initFxIfNeeded();
      startFxLoop();

      if (fxMode === 3) showFxToast('3: Planes');
      else if (fxMode === 4) showFxToast('4: Glitter trail');
      else if (fxMode === 5) showFxToast('5: Fireworks');
      else if (fxMode === 8) showFxToast('8: Ripples');
      else if (fxMode === 9) showFxToast('9: Confetti cannon');
      return;
    }
  }

  function initFxIfNeeded() {
    if (fxInitialized) {
      resizeFxCanvas();
      return;
    }
    resizeFxCanvas();
    window.addEventListener('resize', resizeFxCanvas);

    // Pointer input for interactive modes
    fxCanvas.addEventListener('pointerdown', onFxPointerDown);
    fxCanvas.addEventListener('pointermove', onFxPointerMove);
    fxCanvas.addEventListener('pointerup', onFxPointerUp);
    fxCanvas.addEventListener('pointercancel', onFxPointerUp);

    fxInitialized = true;
  }

  function resizeFxCanvas() {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const rect = fxCanvas.getBoundingClientRect();
    fxCanvas.width = Math.floor(rect.width * dpr);
    fxCanvas.height = Math.floor(rect.height * dpr);
    const ctx = fxCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function clearFxCanvas() {
    const ctx = fxCanvas.getContext('2d');
    const rect = fxCanvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
  }

  function startFxLoop() {
    if (fxRAF) return;
    fxLastTs = performance.now();
    const loop = (ts) => {
      if (liminalActive) { fxRAF = 0; return; }
      const dt = Math.min(0.05, (ts - fxLastTs) / 1000);
      fxLastTs = ts;
      drawFx(dt);

      // Keep animating while a mode needs the canvas loop (interactive or animated overlay)
      // or there are still particles alive.
      const keep = fxModeNeedsCanvasLoop(fxMode)
        || fxPlanes.length || fxGlitter.length || fxFireworks.length || fxRipples.length || fxConfetti.length;
      if (!keep) {
        fxRAF = 0;
        clearFxCanvas();
        return;
      }
      fxRAF = requestAnimationFrame(loop);
    };
    fxRAF = requestAnimationFrame(loop);
  }

  function stopFxLoop() {
    if (fxRAF) cancelAnimationFrame(fxRAF);
    fxRAF = 0;
  }

  function fxPosFromEvent(e) {
    const rect = fxCanvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onFxPointerDown(e) {
    // Focus the viewer so number hotkeys are armed.
    focusViewer();

    if (fxMode === 3) {
      fxCanvas.setPointerCapture?.(e.pointerId);
      const p = fxPosFromEvent(e);
      fxDragStart = { ...p };
      fxDragNow = { ...p };
      return;
    }

    if (fxMode === 5) {
      const p = fxPosFromEvent(e);
      spawnFirework(p.x, p.y);
      startFxLoop();
      return;
    }

    if (fxMode === 8) {
      const p = fxPosFromEvent(e);
      spawnRipple(p.x, p.y);
      startFxLoop();
      return;
    }

    if (fxMode === 9) {
      fxCanvas.setPointerCapture?.(e.pointerId);
      fxSpraying = true;
      const p = fxPosFromEvent(e);
      spawnConfetti(p.x, p.y, 1);
      startFxLoop();
      return;
    }
  }

  function onFxPointerMove(e) {
    if (fxMode === 3) {
      if (!fxDragStart) return;
      fxDragNow = fxPosFromEvent(e);
      return;
    }

    if (fxMode === 4) {
      const p = fxPosFromEvent(e);
      fxLastPointer = p;
      spawnGlitter(p.x, p.y, 6);
      startFxLoop();
      return;
    }

    if (fxMode === 9) {
      if (!fxSpraying) return;
      const p = fxPosFromEvent(e);
      // continuous spray while dragging
      spawnConfetti(p.x, p.y, 0.22);
      startFxLoop();
    }
  }

  function onFxPointerUp(e) {
    if (fxMode === 9) {
      fxSpraying = false;
      return;
    }

    if (fxMode !== 3) return;
    if (!fxDragStart || !fxDragNow) { fxDragStart = null; fxDragNow = null; return; }

    const x0 = fxDragStart.x, y0 = fxDragStart.y;
    const x1 = fxDragNow.x, y1 = fxDragNow.y;
    const dx = x1 - x0;
    const dy = y1 - y0;

    // Treat tiny drags as clicks (spawn a small plane)
    if (Math.hypot(dx, dy) < 10) {
      spawnPlaneAt(x0, y0);
    } else {
      spawnPlaneFromDrag(fxDragStart, fxDragNow);
    }

    fxDragStart = null;
    fxDragNow = null;
    startFxLoop();
  }

  function spawnPlaneAt(x, y) {
    const w = rand(50, 220);
    const h = rand(18, 90);
    const skew = rand(-w * 0.28, w * 0.28);
    fxPlanes.push({
      ...makePlane({
        x: x - w / 2,
        y: y - h / 2,
        w,
        h,
        skew,
        color: pick(palette),
        vx: rand(-14, 14),
        vy: rand(-14, 14),
        alpha: rand(0.45, 0.85)
      }),
      life: rand(7, 16)
    });
    if (fxPlanes.length > 180) fxPlanes.splice(0, fxPlanes.length - 180);
  }

  function spawnPlaneFromDrag(a, b) {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.max(18, Math.abs(b.x - a.x));
    const h = Math.max(12, Math.abs(b.y - a.y));
    const direction = (b.x - a.x) >= 0 ? 1 : -1;
    const skew = direction * clamp(w * rand(0.10, 0.28), 8, 180) * (Math.random() < 0.5 ? 1 : -1);

    fxPlanes.push({
      ...makePlane({
        x, y, w, h, skew,
        color: pick(palette),
        vx: rand(-16, 16),
        vy: rand(-16, 16),
        alpha: rand(0.45, 0.90)
      }),
      life: rand(10, 22)
    });

    if (fxPlanes.length > 220) fxPlanes.splice(0, fxPlanes.length - 220);
  }

  function spawnGlitter(x, y, count) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      fxGlitter.push({
        x: x + rand(-6, 6),
        y: y + rand(-6, 6),
        vx: rand(-40, 40),
        vy: rand(-40, 40),
        size: rand(1.4, 3.4),
        life: rand(0.5, 1.4),
        hue: (now * 0.04 + rand(-50, 50)) % 360
      });
    }
    if (fxGlitter.length > 1400) fxGlitter.splice(0, fxGlitter.length - 1400);
  }

  function spawnFirework(x, y) {
    const baseHue = rand(0, 360);
    const particles = Math.floor(rand(45, 80));
    for (let i = 0; i < particles; i++) {
      const a = rand(0, Math.PI * 2);
      const s = rand(120, 480);
      fxFireworks.push({
        x,
        y,
        px: x,
        py: y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: rand(0.9, 1.9),
        hue: (baseHue + rand(-30, 30)) % 360,
        size: rand(1.2, 2.8)
      });
    }
    if (fxFireworks.length > 2000) fxFireworks.splice(0, fxFireworks.length - 2000);
  }

  function spawnRipple(x, y) {
    const baseHue = rand(0, 360);
    const rings = Math.floor(rand(2, 4));
    for (let i = 0; i < rings; i++) {
      const life = rand(0.7, 1.6);
      fxRipples.push({
        x,
        y,
        r: rand(0, 18),
        speed: rand(260, 680),
        life,
        maxLife: life,
        hue: (baseHue + rand(-30, 30)) % 360,
        width: rand(1.4, 3.4)
      });
    }
    if (fxRipples.length > 420) fxRipples.splice(0, fxRipples.length - 420);
  }

  function spawnConfetti(x, y, strength = 1) {
    const s = clamp(Number.isFinite(strength) ? strength : 1, 0.08, 1);
    const baseHue = rand(0, 360);
    const count = Math.floor(rand(14, 22) + 22 * s);
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const speed = rand(90, 520) * (0.35 + 0.85 * s);
      const size = rand(2.6, 7.8) * (0.55 + 0.65 * s);
      fxConfetti.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - rand(140, 360) * (0.3 + s),
        rot: rand(0, Math.PI * 2),
        vr: rand(-9, 9),
        size,
        w: size * rand(0.7, 1.3),
        h: size * rand(0.4, 0.9),
        life: rand(0.9, 1.8) * (0.6 + 0.7 * s),
        hue: (baseHue + rand(-70, 70)) % 360,
        alpha: rand(0.55, 0.95),
        kind: Math.random() < 0.25 ? 'spark' : 'rect'
      });
    }
    if (fxConfetti.length > 2600) fxConfetti.splice(0, fxConfetti.length - 2600);
  }

  function updateGrainBuffer() {
    if (!grain.ctx) grain.ctx = grain.canvas.getContext('2d');
    const gctx = grain.ctx;
    const img = gctx.createImageData(grain.w, grain.h);
    const data = img.data;
    for (let i = 0; i < data.length; i += 4) {
      const v = (Math.random() * 255) | 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = (Math.random() * 95) | 0;
    }
    gctx.putImageData(img, 0, 0);
    grain.last = performance.now();
  }

  function drawFilmGrain(ctx, W, H, alpha, style = 'overlay') {
    const now = performance.now();
    if (now - grain.last > 42) updateGrainBuffer();

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = style;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(grain.canvas, 0, 0, W, H);
    ctx.restore();

    // Occasional dust/scratch accents (subtle)
    if (fxMode === 6 && Math.random() < 0.10) {
      ctx.save();
      ctx.globalAlpha = 0.08;
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      const x = rand(0, W);
      ctx.beginPath();
      ctx.moveTo(x, rand(-20, H * 0.4));
      ctx.lineTo(x + rand(-20, 20), rand(H * 0.6, H + 20));
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawFx(dt) {
    const ctx = fxCanvas.getContext('2d');
    const rect = fxCanvas.getBoundingClientRect();
    const W = rect.width;
    const H = rect.height;

    // Transparent clear
    ctx.clearRect(0, 0, W, H);

    // CRT rolling band (extra motion on top of the CSS scanlines)
    if (fxMode === 7) {
      const t = performance.now() / 1000;
      const bandH = 120;
      const y = ((t * 70) % (H + bandH)) - bandH;
      ctx.save();
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = 0.10;
      const g = ctx.createLinearGradient(0, y, 0, y + bandH);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, W, bandH);
      ctx.restore();
    }

    // Planes
    if (fxPlanes.length) {
      for (let i = fxPlanes.length - 1; i >= 0; i--) {
        const p = fxPlanes[i];
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        // Soft wrap
        const margin = Math.max(p.w, p.h) * 0.8;
        if (p.x > W + margin) p.x = -margin;
        if (p.x < -margin) p.x = W + margin;
        if (p.y > H + margin) p.y = -margin;
        if (p.y < -margin) p.y = H + margin;

        if (p.life <= 0) {
          fxPlanes.splice(i, 1);
          continue;
        }
        const fade = clamp(p.life / 2.2, 0, 1);
        ctx.save();
        ctx.globalAlpha = p.alpha * fade;
        ctx.shadowColor = 'rgba(0,0,0,0.14)';
        ctx.shadowBlur = 8;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = p.color;
        fillParallelogram(ctx, p.x, p.y, p.w, p.h, p.skew);
        ctx.restore();
      }
    }

    // Drag preview for plane mode
    if (fxMode === 3 && fxDragStart && fxDragNow) {
      const x = Math.min(fxDragStart.x, fxDragNow.x);
      const y = Math.min(fxDragStart.y, fxDragNow.y);
      const w = Math.max(1, Math.abs(fxDragNow.x - fxDragStart.x));
      const h = Math.max(1, Math.abs(fxDragNow.y - fxDragStart.y));
      const skew = (fxDragNow.x - fxDragStart.x) >= 0 ? w * 0.18 : -w * 0.18;

      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 7]);
      strokeParallelogram(ctx, x, y, w, h, skew);
      ctx.restore();
    }

    // Glitter
    if (fxGlitter.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = fxGlitter.length - 1; i >= 0; i--) {
        const g = fxGlitter[i];
        g.life -= dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.vx *= Math.pow(0.92, dt * 60);
        g.vy *= Math.pow(0.92, dt * 60);
        if (g.life <= 0) {
          fxGlitter.splice(i, 1);
          continue;
        }
        const a = clamp(g.life / 1.0, 0, 1);
        ctx.beginPath();
        ctx.fillStyle = `hsla(${g.hue}, 100%, 70%, ${0.55 * a})`;
        ctx.shadowColor = `hsla(${g.hue}, 100%, 70%, ${0.65 * a})`;
        ctx.shadowBlur = 12;
        ctx.arc(g.x, g.y, g.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Fireworks
    if (fxFireworks.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = fxFireworks.length - 1; i >= 0; i--) {
        const p = fxFireworks[i];
        p.life -= dt;
        p.px = p.x;
        p.py = p.y;
        p.vy += 260 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= Math.pow(0.985, dt * 60);
        p.vy *= Math.pow(0.985, dt * 60);

        if (p.life <= 0) {
          fxFireworks.splice(i, 1);
          continue;
        }
        const a = clamp(p.life / 1.5, 0, 1);
        ctx.strokeStyle = `hsla(${p.hue}, 100%, 70%, ${0.55 * a})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();

        ctx.fillStyle = `hsla(${p.hue}, 100%, 70%, ${0.65 * a})`;
        ctx.shadowColor = `hsla(${p.hue}, 100%, 70%, ${0.75 * a})`;
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Ripples
    if (fxRipples.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = fxRipples.length - 1; i >= 0; i--) {
        const r = fxRipples[i];
        r.life -= dt;
        r.r += r.speed * dt;
        if (r.life <= 0) {
          fxRipples.splice(i, 1);
          continue;
        }
        const a = clamp(r.life / r.maxLife, 0, 1);
        ctx.lineWidth = r.width;
        ctx.strokeStyle = `hsla(${r.hue}, 100%, 72%, ${0.55 * a})`;
        ctx.shadowColor = `hsla(${r.hue}, 100%, 72%, ${0.35 * a})`;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Confetti
    if (fxConfetti.length) {
      ctx.save();
      for (let i = fxConfetti.length - 1; i >= 0; i--) {
        const c = fxConfetti[i];
        c.life -= dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.vy += 520 * dt;
        c.vx *= Math.pow(0.985, dt * 60);
        c.vy *= Math.pow(0.985, dt * 60);
        c.rot += c.vr * dt;

        if (c.life <= 0 || c.y > H + 120 || c.x < -120 || c.x > W + 120) {
          fxConfetti.splice(i, 1);
          continue;
        }

        const a = clamp(c.life / 1.2, 0, 1);
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        if (c.kind === 'spark') {
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `hsla(${c.hue}, 100%, 72%, ${0.65 * a * c.alpha})`;
          ctx.lineWidth = 2;
          ctx.shadowColor = `hsla(${c.hue}, 100%, 72%, ${0.55 * a})`;
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.moveTo(-c.w, 0);
          ctx.lineTo(c.w, 0);
          ctx.moveTo(0, -c.h);
          ctx.lineTo(0, c.h);
          ctx.stroke();
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = `hsla(${c.hue}, 100%, 65%, ${0.70 * a * c.alpha})`;
          ctx.shadowColor = `hsla(${c.hue}, 100%, 65%, ${0.25 * a})`;
          ctx.shadowBlur = 10;
          ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        }
        ctx.restore();
      }
      ctx.restore();
    }

    // Film grain overlays (noir / CRT)
    if (fxMode === 6) {
      drawFilmGrain(ctx, W, H, 0.20, 'soft-light');
    } else if (fxMode === 7) {
      drawFilmGrain(ctx, W, H, 0.12, 'overlay');
    }
  }

  // Add files
  addFilesBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length) addFiles(files);
    fileInput.value = '';
  });

  // Add YouTube link
  function addYouTubeLink(input) {
    const id = parseYouTubeId(input);
    if (!id) {
      showFxToast('Not a valid YouTube link/ID');
      return;
    }

    const item = {
      id: uid(),
      type: 'youtube',
      name: `YouTube: ${id}`,
      size: 0,
      skip: false,
      youtubeId: id,
      youtubeUrl: (input || '').trim(),
      mute: true
    };

    playlist.push(item);

    if (currentIndex < 0 || playlist[currentIndex]?.skip) {
      const fp = findFirstPlayableIndex();
      if (fp >= 0) currentIndex = fp;
    }
    renderPlaylist();
    updateEmptyState();

    // Preload the API early so it is ready by the time it plays.
    ensureYouTubeApi();

    // If already started/running and nothing is playing, start playing.
    if (userStarted && deckRunning && playlist.length > 0) {
      if (videoPlayer.style.display === 'none' && gifPlayer.style.display === 'none' && ytWrapper.style.display === 'none') {
        playCurrent();
      }
    }
  }

  addLinkBtn.addEventListener('click', () => {
    // Keep it quick: focus the input so you can paste immediately.
    toggleLeftPanel(true);
    linkInput.focus();
    linkInput.select();
  });

  confirmLinkBtn.addEventListener('click', () => {
    const v = (linkInput.value || '').trim();
    if (!v) return;
    addYouTubeLink(v);
    linkInput.value = '';
    linkInput.blur();
    focusViewer();
  });

  linkInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      confirmLinkBtn.click();
    } else if (e.key === 'Escape') {
      linkInput.blur();
      focusViewer();
    }
  });

  // Drop zone
  dropZone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('dragover');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('dragover');
    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length) addFiles(files);
    const text = (e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain') || '').trim();
    if (text) {
      // Sometimes file drops include a text uri-list; only treat it as a YouTube link if it parses.
      const id = parseYouTubeId(text);
      if (id) addYouTubeLink(text);
    }
  });

  clearPlaylistBtn.addEventListener('click', () => {
    stopPlayback();
    if (floatTimeout) { clearTimeout(floatTimeout); floatTimeout = null; }
    playlist = [];
    currentIndex = -1;
    renderPlaylist();
    updateEmptyState();
  });

  function addFiles(files) {
    const accepted = [];
    for (const f of files) {
      const name = (f.name || '').toLowerCase();
      const isGif = (f.type === 'image/gif') || name.endsWith('.gif');
      const isMp4 = (f.type === 'video/mp4') || name.endsWith('.mp4');
      if (!isGif && !isMp4) continue;
      accepted.push(f);
    }

    if (!accepted.length) return;

    for (const f of accepted) {
      const nameLower = (f.name || '').toLowerCase();
      const isGif = (f.type === 'image/gif') || nameLower.endsWith('.gif');
      const item = {
        id: uid(),
        type: isGif ? 'gif' : 'video',
        name: f.name || (isGif ? 'GIF' : 'Video'),
        file: f,
        size: f.size || 0,
        skip: false,
      };
      if (item.type === 'gif') item.durationSec = 5;
      playlist.push(item);
    }

    if (currentIndex < 0 || playlist[currentIndex]?.skip) {
      const fp = findFirstPlayableIndex();
      if (fp >= 0) currentIndex = fp;
    }
    renderPlaylist();
    updateEmptyState();

    // If already started/running and nothing is playing, start playing.
    if (userStarted && deckRunning && playlist.length > 0) {
      // If no media shown, kick playback.
      if (videoPlayer.style.display === 'none' && gifPlayer.style.display === 'none' && ytWrapper.style.display === 'none') {
        playCurrent();
      }
    }
  }

  // Playlist UI + reordering
  let dragActiveId = null;

  mediaListEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    const dragging = mediaListEl.querySelector('.dragging');
    if (!dragging) return;

    const afterEl = getDragAfterElement(mediaListEl, e.clientY);
    if (afterEl == null) mediaListEl.appendChild(dragging);
    else mediaListEl.insertBefore(dragging, afterEl);
  });

  function getDragAfterElement(container, y) {
    const draggableElements = [...container.querySelectorAll('.media-item:not(.dragging)')];
    let closest = { offset: Number.NEGATIVE_INFINITY, element: null };
    for (const child of draggableElements) {
      const box = child.getBoundingClientRect();
      const offset = y - (box.top + box.height / 2);
      if (offset < 0 && offset > closest.offset) {
        closest = { offset, element: child };
      }
    }
    return closest.element;
  }

  function syncPlaylistOrderFromDOM() {
    const ids = Array.from(mediaListEl.querySelectorAll('.media-item')).map(li => li.dataset.id);
    const byId = new Map(playlist.map(it => [it.id, it]));
    const newList = [];
    for (const id of ids) {
      const it = byId.get(id);
      if (it) newList.push(it);
    }
    // Keep any items not in DOM (shouldn't happen)
    for (const it of playlist) {
      if (!ids.includes(it.id)) newList.push(it);
    }
    const currentId = playlist[currentIndex]?.id;
    playlist = newList;
    if (currentId) currentIndex = Math.max(0, playlist.findIndex(it => it.id === currentId));
    renderPlaylist();
  }

  function renderPlaylist() {
    mediaListEl.innerHTML = '';
    for (let i = 0; i < playlist.length; i++) {
      const item = playlist[i];

      const li = document.createElement('li');
      li.className = 'media-item' + (i === currentIndex ? ' current' : '') + (item.skip ? ' skipped' : '');
      li.draggable = true;
      li.dataset.id = item.id;

      li.addEventListener('dragstart', (e) => {
        dragActiveId = item.id;
        li.classList.add('dragging');
        try { e.dataTransfer.effectAllowed = 'move'; } catch (_) {}
      });
      li.addEventListener('dragend', () => {
        li.classList.remove('dragging');
        dragActiveId = null;
        syncPlaylistOrderFromDOM();
      });

      const handle = document.createElement('div');
      handle.className = 'handle';
      handle.textContent = '⋮⋮';

      const main = document.createElement('div');
      main.className = 'item-main';

      const name = document.createElement('div');
      name.className = 'item-name';
      name.textContent = item.name;
      main.appendChild(name);

      const meta = document.createElement('div');
      meta.className = 'item-meta';

      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = item.type === 'gif' ? 'GIF' : (item.type === 'video' ? 'MP4' : 'YT');
      meta.appendChild(badge);

      if (item.skip) {
        const sb = document.createElement('span');
        sb.className = 'badge badge-skip';
        sb.textContent = 'SKIP';
        meta.appendChild(sb);
      }

      if (item.type === 'youtube') {
        const idText = document.createElement('span');
        idText.textContent = (item.youtubeId || '').slice(0, 11);
        meta.appendChild(idText);

        const mb = document.createElement('span');
        mb.className = 'badge';
        mb.textContent = item.mute ? 'MUTED' : 'LIVE';
        meta.appendChild(mb);
      } else {
        const size = document.createElement('span');
        size.textContent = bytesToNice(item.size);
        meta.appendChild(size);
      }

      if (item.type === 'gif') {
        const dur = document.createElement('input');
        dur.type = 'number';
        dur.min = '0.2';
        dur.step = '0.2';
        dur.value = String(item.durationSec ?? 5);
        dur.className = 'duration-input';
        dur.title = 'Seconds to show this GIF';
        dur.addEventListener('change', () => {
          const v = parseFloat(dur.value);
          item.durationSec = clamp(Number.isFinite(v) ? v : 5, 0.2, 9999);
          // If currently playing this gif, update remaining if not in liminal
          if (playlist[currentIndex]?.id === item.id && gifTimer && !liminalActive) {
            // restart timer from now with new full duration
            startGifTimer(item.durationSec);
          }
        });

        const durLabel = document.createElement('span');
        durLabel.className = 'badge';
        durLabel.textContent = 'sec';
        meta.appendChild(dur);
        meta.appendChild(durLabel);
      }

      main.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'item-actions';

      const playBtn = document.createElement('button');
      playBtn.className = 'small-btn';
      playBtn.textContent = 'Play';
      playBtn.addEventListener('click', () => {
        currentIndex = i;
        renderPlaylist();
        if (userStarted) {
          deckRunning = true;
          playCurrent(true);
          scheduleFloat();
        }
      });

      let muteBtn = null;
      if (item.type === 'youtube') {
        muteBtn = document.createElement('button');
        muteBtn.className = 'small-btn' + (item.mute ? ' toggled' : '');
        muteBtn.textContent = item.mute ? 'Unmute' : 'Mute';
        muteBtn.title = 'Toggle mute for this YouTube cue';
        muteBtn.addEventListener('click', () => {
          item.mute = !item.mute;
          renderPlaylist();

          // If currently playing, apply immediately.
          const cur = playlist[currentIndex];
          if (cur && cur.id === item.id && cur.type === 'youtube' && ytPlayer) {
            try {
              if (item.mute) ytPlayer.mute(); else ytPlayer.unMute();
            } catch (_) {}
          }
        });
      }

      const skipBtn = document.createElement('button');
      skipBtn.className = 'small-btn' + (item.skip ? ' toggled' : '');
      skipBtn.textContent = item.skip ? 'Unskip' : 'Skip';
      skipBtn.title = 'Toggle skip for playback';
      skipBtn.addEventListener('click', () => {
        item.skip = !item.skip;
        renderPlaylist();
        updateEmptyState();

        if (!userStarted || !deckRunning || liminalActive) return;

        // If everything becomes skipped, stop.
        if (playableCount() === 0) {
          stopPlayback();
          return;
        }

        // If current item is now skipped, jump forward immediately.
        if (playlist[currentIndex]?.id === item.id && item.skip) {
          next();
          return;
        }

        // If nothing is showing (e.g. we were in an all-skipped state), restart playback.
        if (videoPlayer.style.display === 'none' && gifPlayer.style.display === 'none' && ytWrapper.style.display === 'none') {
          if (currentIndex < 0 || playlist[currentIndex]?.skip) {
            currentIndex = findFirstPlayableIndex();
          }
          playCurrent();
        }
      });

      const rmBtn = document.createElement('button');
      rmBtn.className = 'small-btn';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', () => {
        const removingCurrent = (i === currentIndex);
        const removedId = item.id;

        // Stop playback if removing current
        if (removingCurrent) stopPlayback();

        playlist = playlist.filter(it => it.id !== removedId);
        if (!playlist.length) {
          currentIndex = -1;
        } else if (removingCurrent) {
          currentIndex = clamp(i, 0, playlist.length - 1);
        } else {
          // keep same current item by id
          const currentId = playlist[currentIndex]?.id;
          currentIndex = Math.max(0, playlist.findIndex(it => it.id === currentId));
        }

        renderPlaylist();
        updateEmptyState();

        if (userStarted && deckRunning && playlist.length) {
          playCurrent();
        }
      });

      actions.appendChild(playBtn);
      if (muteBtn) actions.appendChild(muteBtn);
      actions.appendChild(skipBtn);
      actions.appendChild(rmBtn);

      li.appendChild(handle);
      li.appendChild(main);
      li.appendChild(actions);

      mediaListEl.appendChild(li);
    }
  }

  // Playback controls
  function stopPlayback() {
    clearGifTimer();
    gifRemainingMs = 0;
    gifStartTs = 0;

    try {
      videoPlayer.pause();
    } catch (_) {}

    // Stop YouTube if it was playing
    try {
      if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();
    } catch (_) {}
    ytCurrentVideoId = '';

    stopCurrentObjectURL();
    videoPlayer.removeAttribute('src');
    gifPlayer.removeAttribute('src');
    hideAllMedia();

    // Don't change deckRunning; just stop current media display.
  }

  function playCurrent(force = false) {
    if (liminalActive) return;
    if (!userStarted || !deckRunning) return;
    if (playlist.length === 0) {
      stopPlayback();
      updateEmptyState();
      return;
    }

    if (currentIndex < 0) {
      currentIndex = findFirstPlayableIndex();
    }

    if (currentIndex < 0) {
      // All skipped
      stopPlayback();
      updateEmptyState();
      return;
    }

    // If current is skipped and this isn't a forced manual play, jump.
    if (playlist[currentIndex]?.skip && !force) {
      const idx = findNextPlayableIndex(currentIndex, +1);
      if (idx < 0) {
        stopPlayback();
        updateEmptyState();
        return;
      }
      currentIndex = idx;
    }

    const item = playlist[currentIndex];
    renderPlaylist();
    updateEmptyState();

    clearGifTimer();
    gifRemainingMs = 0;
    gifStartTs = 0;

    // Cleanup previous source
    try { videoPlayer.pause(); } catch (_) {}
    videoPlayer.onended = null;
    try {
      if (ytPlayer && typeof ytPlayer.stopVideo === 'function') ytPlayer.stopVideo();
    } catch (_) {}
    stopCurrentObjectURL();

    if (item.type === 'video') {
      const url = URL.createObjectURL(item.file);
      currentObjectURL = url;

      gifPlayer.style.display = 'none';
      ytWrapper.style.display = 'none';
      ytWrapper.setAttribute('aria-hidden', 'true');
      videoPlayer.style.display = 'block';
      videoPlayer.src = url;

      // Ensure we start from beginning
      try { videoPlayer.currentTime = 0; } catch (_) {}

      // Autoplay attempt
      const p = videoPlayer.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          // If autoplay fails, user can press Start again or click video.
          // Keep UI alive; don't crash.
        });
      }

      videoPlayer.onended = () => next();
    } else if (item.type === 'youtube') {
      // Show YouTube wrapper and lazily load the Iframe API.
      videoPlayer.style.display = 'none';
      gifPlayer.style.display = 'none';
      ytWrapper.style.display = 'block';
      ytWrapper.setAttribute('aria-hidden', 'false');

      const id = item.youtubeId || parseYouTubeId(item.youtubeUrl || '');
      if (!id) {
        showFxToast('Invalid YouTube cue');
        window.setTimeout(() => { if (!liminalActive) next(); }, 350);
        return;
      }

      // Attempt to load & play the YouTube video.
      playYouTubeById(id, !!item.mute);
    } else {
      const url = URL.createObjectURL(item.file);
      currentObjectURL = url;

      videoPlayer.style.display = 'none';
      ytWrapper.style.display = 'none';
      ytWrapper.setAttribute('aria-hidden', 'true');
      gifPlayer.style.display = 'block';
      gifPlayer.src = url;

      const dur = clamp(Number(item.durationSec ?? 5), 0.2, 9999);
      startGifTimer(dur);
    }
  }

  function startGifTimer(durationSec) {
    clearGifTimer();
    gifStartTs = Date.now();
    const ms = Math.floor(durationSec * 1000);
    gifRemainingMs = ms;
    gifTimer = setTimeout(() => {
      gifTimer = null;
      next();
    }, ms);
  }

  function next() {
    if (playlist.length === 0) return;
    const idx = findNextPlayableIndex(currentIndex, +1);
    if (idx < 0) {
      // Nothing playable
      stopPlayback();
      updateEmptyState();
      return;
    }
    currentIndex = idx;
    playCurrent();
  }

  function prev() {
    if (playlist.length === 0) return;
    const idx = findNextPlayableIndex(currentIndex, -1);
    if (idx < 0) {
      stopPlayback();
      updateEmptyState();
      return;
    }
    currentIndex = idx;
    playCurrent();
  }

  // Start button: required for autoplay in many browsers
  startBtn.addEventListener('click', () => {
    userStarted = true;
    deckRunning = true;
    focusViewer();
    updateEmptyState();
    if (playlist.length > 0) {
      if (currentIndex < 0 || playlist[currentIndex]?.skip) {
        currentIndex = findFirstPlayableIndex();
      }
      playCurrent();
    }
    scheduleFloat();
  });

  // Click viewer to resume video if browser blocked play()
  viewer.addEventListener('click', () => {
    focusViewer();
    if (!userStarted) return;
    if (!deckRunning) return;
    if (liminalActive) return;

    // Attempt to resume if video is current
    const item = playlist[currentIndex];
    if (!item) return;
    if (item.type === 'video' && videoPlayer.style.display === 'block') {
      const p = videoPlayer.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else if (item.type === 'youtube' && ytWrapper.style.display === 'block') {
      // Some browsers require a click gesture for YouTube autoplay/unmute.
      ensureYouTubeApi();
      try {
        if (ytPlayer) {
          try { if (item.mute) ytPlayer.mute(); else ytPlayer.unMute(); } catch (_) {}
          if (typeof ytPlayer.playVideo === 'function') ytPlayer.playVideo();
        }
      } catch (_) {}
    }
  });

  // Keyboard controls
  window.addEventListener('keydown', (e) => {
    if (isEditableTarget(document.activeElement)) return;

    // Backspace = escape (clear FX / close overlays / close panels)
    if (e.code === 'Backspace') {
      e.preventDefault();

      if (liminalActive) {
        toggleLiminal();
        return;
      }

      let did = false;
      if (fxMode !== 0) {
        setFxMode(0);
        did = true;
      }
      if (leftPanel.classList.contains('open')) {
        toggleLeftPanel(false);
        did = true;
      }
      if (bottomPanel.classList.contains('open')) {
        toggleBottomPanel(false);
        did = true;
      }
      if (!did) showFxToast('Escape');
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      toggleLiminal();
      return;
    }

    // FX hotkeys: press 0–9 (won't trigger if you're typing in an input/textarea)
    if (!liminalActive) {
      const k = e.key;
      if (k && /^[0-9]$/.test(k) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        focusViewer();
        setFxMode(parseInt(k, 10));
        return;
      }
    }

    if (!userStarted || !deckRunning || liminalActive) return;
    if (playlist.length === 0) return;

    if (e.code === 'ArrowRight' || e.code === 'ArrowDown') {
      e.preventDefault();
      next();
    } else if (e.code === 'ArrowLeft' || e.code === 'ArrowUp') {
      e.preventDefault();
      prev();
    } else if (e.key?.toLowerCase() === 'm') {
      toggleLeftPanel();
    }
  });

  // Liminal toggle
  function toggleLiminal() {
    if (!userStarted) return; // requires a gesture before we do overlays
    liminalActive = !liminalActive;

    if (liminalActive) {
      // Pause deck advance but preserve state
      pauseDeckForLiminal();
      openLiminal();
    } else {
      closeLiminal();
      resumeDeckAfterLiminal();
    }
  }

  function pauseDeckForLiminal() {
    // Freeze timer so we don't advance while in liminal
    if (gifTimer) {
      clearGifTimer();
      const elapsed = Date.now() - gifStartTs;
      gifRemainingMs = Math.max(0, gifRemainingMs - elapsed);
    }
    try {
      if (!videoPlayer.paused) videoPlayer.pause();
    } catch (_) {}

    try {
      const item = playlist[currentIndex];
      if (item && item.type === 'youtube' && ytPlayer && typeof ytPlayer.pauseVideo === 'function') {
        ytPlayer.pauseVideo();
      }
    } catch (_) {}
  }

  function resumeDeckAfterLiminal() {
    // Resume video / gif timer
    const item = playlist[currentIndex];
    if (!item) return;

    if (item.type === 'video' && videoPlayer.style.display === 'block') {
      const p = videoPlayer.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } else if (item.type === 'youtube' && ytWrapper.style.display === 'block') {
      try {
        if (ytPlayer) {
          try { if (item.mute) ytPlayer.mute(); else ytPlayer.unMute(); } catch (_) {}
          if (typeof ytPlayer.playVideo === 'function') ytPlayer.playVideo();
        }
      } catch (_) {}
    } else if (item.type === 'gif' && gifPlayer.style.display === 'block') {
      if (gifRemainingMs > 0) {
        gifStartTs = Date.now();
        clearGifTimer();
        gifTimer = setTimeout(() => {
          gifTimer = null;
          next();
        }, gifRemainingMs);
      }
    }
  }

  function openLiminal() {
    // Pause FX canvas loop while liminal is active.
    stopFxLoop();
    liminalOverlay.classList.remove('hidden');
    liminalOverlay.setAttribute('aria-hidden', 'false');

    initLiminalIfNeeded();
    startLiminalLoop();
  }

  function closeLiminal() {
    liminalOverlay.classList.add('hidden');
    liminalOverlay.setAttribute('aria-hidden', 'true');

    // Restore focus back to viewer so FX hotkeys work immediately.
    focusViewer();

    // Resume FX canvas loop if an interactive mode is enabled.
    if ((fxMode >= 3 && fxMode <= 5) || fxPlanes.length || fxGlitter.length || fxFireworks.length) {
      startFxLoop();
    }

    stopLiminalLoop();
    dragStart = null;
    dragNow = null;
  }

  function initLiminalIfNeeded() {
    if (!liminalInitialized) {
      // Resize canvas + keep it correct on window resize
      resizeLiminalCanvas();
      window.addEventListener('resize', resizeLiminalCanvas);

      // Input: drag to create planes
      liminalCanvas.addEventListener('pointerdown', onLiminalPointerDown);
      liminalCanvas.addEventListener('pointermove', onLiminalPointerMove);
      liminalCanvas.addEventListener('pointerup', onLiminalPointerUp);
      liminalCanvas.addEventListener('pointercancel', onLiminalPointerUp);

      liminalInitialized = true;
    } else {
      // Ensure correct size if the canvas container changed
      resizeLiminalCanvas();
    }

    // Only seed once per session
    if (planes.length === 0) seedPlanes();
  }

  function resizeLiminalCanvas() {
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    const rect = liminalCanvas.getBoundingClientRect();
    liminalCanvas.width = Math.floor(rect.width * dpr);
    liminalCanvas.height = Math.floor(rect.height * dpr);
    const ctx = liminalCanvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seedPlanes() {
    const rect = liminalCanvas.getBoundingClientRect();
    const W = rect.width;
    const H = rect.height;

    const presets = [
      { w: W * 0.35, h: H * 0.08, x: W * 0.05, y: H * 0.12, color: palette[0] },
      { w: W * 0.18, h: H * 0.07, x: W * 0.18, y: H * 0.22, color: palette[1] },
      { w: W * 0.10, h: H * 0.05, x: W * 0.42, y: H * 0.28, color: palette[2] },
      { w: W * 0.16, h: H * 0.06, x: W * 0.72, y: H * 0.20, color: palette[4] },
      { w: W * 0.10, h: H * 0.04, x: W * 0.78, y: H * 0.38, color: palette[5] },
      { w: W * 0.22, h: H * 0.07, x: W * 0.10, y: H * 0.78, color: palette[3] },
      { w: W * 0.42, h: H * 0.10, x: W * 0.00, y: H * 0.88, color: palette[2] },
    ];

    for (const p of presets) {
      planes.push(makePlane({
        x: p.x, y: p.y, w: p.w, h: p.h,
        skew: rand(-p.w * 0.25, p.w * 0.25),
        color: p.color,
        vx: rand(-6, 6),
        vy: rand(-6, 6),
        alpha: 0.9
      }));
    }

    // Some extras
    for (let i = 0; i < 8; i++) {
      planes.push(makePlane({
        x: rand(-W * 0.2, W * 1.1),
        y: rand(-H * 0.2, H * 1.1),
        w: rand(60, 220),
        h: rand(22, 90),
        skew: rand(-80, 80),
        color: pick(palette),
        vx: rand(-10, 10),
        vy: rand(-10, 10),
        alpha: rand(0.55, 0.9)
      }));
    }
  }

  function makePlane({x,y,w,h,skew,color,vx,vy,alpha}) {
    return { x, y, w, h, skew, color, vx, vy, alpha };
  }

  function onLiminalPointerDown(e) {
    liminalCanvas.setPointerCapture?.(e.pointerId);
    const rect = liminalCanvas.getBoundingClientRect();
    dragStart = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    dragNow = { ...dragStart };
  }

  function onLiminalPointerMove(e) {
    if (!dragStart) return;
    const rect = liminalCanvas.getBoundingClientRect();
    dragNow = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onLiminalPointerUp(e) {
    if (!dragStart || !dragNow) { dragStart = null; dragNow = null; return; }

    const x0 = dragStart.x, y0 = dragStart.y;
    const x1 = dragNow.x, y1 = dragNow.y;
    const x = Math.min(x0, x1);
    const y = Math.min(y0, y1);
    const w = Math.max(18, Math.abs(x1 - x0));
    const h = Math.max(12, Math.abs(y1 - y0));

    // Skew direction based on drag direction
    const direction = (x1 - x0) >= 0 ? 1 : -1;
    const skew = direction * clamp(w * rand(0.10, 0.28), 8, 160) * (Math.random() < 0.5 ? 1 : -1);

    planes.push(makePlane({
      x, y, w, h, skew,
      color: pick(palette),
      vx: rand(-14, 14),
      vy: rand(-14, 14),
      alpha: rand(0.55, 0.92)
    }));

    // Limit total planes to keep it smooth
    if (planes.length > 160) planes.splice(0, planes.length - 160);

    dragStart = null;
    dragNow = null;
  }

  function startLiminalLoop() {
    lastFrameTs = performance.now();
    const loop = (ts) => {
      if (!liminalActive) return;
      const dt = Math.min(0.05, (ts - lastFrameTs) / 1000);
      lastFrameTs = ts;
      drawLiminal(dt);
      liminalRAF = requestAnimationFrame(loop);
    };
    liminalRAF = requestAnimationFrame(loop);
  }

  function stopLiminalLoop() {
    if (liminalRAF) cancelAnimationFrame(liminalRAF);
    liminalRAF = 0;
  }

  function drawLiminal(dt) {
    const ctx = liminalCanvas.getContext('2d');
    const rect = liminalCanvas.getBoundingClientRect();
    const W = rect.width;
    const H = rect.height;

    // White background
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    // Update + draw planes
    for (const p of planes) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Wrap softly
      const margin = Math.max(p.w, p.h) * 0.6;
      if (p.x > W + margin) p.x = -margin;
      if (p.x < -margin) p.x = W + margin;
      if (p.y > H + margin) p.y = -margin;
      if (p.y < -margin) p.y = H + margin;

      drawPlane(ctx, p);
    }

    // Draw drag preview
    if (dragStart && dragNow) {
      const x = Math.min(dragStart.x, dragNow.x);
      const y = Math.min(dragStart.y, dragNow.y);
      const w = Math.max(1, Math.abs(dragNow.x - dragStart.x));
      const h = Math.max(1, Math.abs(dragNow.y - dragStart.y));
      const skew = (dragNow.x - dragStart.x) >= 0 ? w * 0.18 : -w * 0.18;

      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 7]);
      strokeParallelogram(ctx, x, y, w, h, skew);
      ctx.restore();
    }

    // Ripples
    if (fxRipples.length) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = fxRipples.length - 1; i >= 0; i--) {
        const r = fxRipples[i];
        r.life -= dt;
        r.r += r.speed * dt;
        if (r.life <= 0) {
          fxRipples.splice(i, 1);
          continue;
        }
        const a = clamp(r.life / r.maxLife, 0, 1);
        ctx.strokeStyle = `hsla(${r.hue}, 100%, 70%, ${0.55 * a})`;
        ctx.lineWidth = r.width;
        ctx.shadowColor = `hsla(${r.hue}, 100%, 70%, ${0.55 * a})`;
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();

        // echo ring
        if (Math.random() < 0.08) {
          ctx.globalAlpha = 0.22 * a;
          ctx.beginPath();
          ctx.arc(r.x + rand(-6, 6), r.y + rand(-6, 6), r.r * 0.72, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
    }

    // Confetti / sparkles
    if (fxConfetti.length) {
      const gravity = 520;
      for (let i = fxConfetti.length - 1; i >= 0; i--) {
        const c = fxConfetti[i];
        c.life -= dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.vy += gravity * dt;
        c.vx *= Math.pow(0.985, dt * 60);
        c.vy *= Math.pow(0.985, dt * 60);
        c.rot += c.vr * dt;

        if (c.life <= 0 || c.y > H + 120 || c.x < -200 || c.x > W + 200) {
          fxConfetti.splice(i, 1);
          continue;
        }
        const a = clamp(c.life / 1.2, 0, 1) * c.alpha;

        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate(c.rot);
        if (c.kind === 'spark') {
          ctx.globalCompositeOperation = 'lighter';
          ctx.strokeStyle = `hsla(${c.hue}, 100%, 70%, ${0.65 * a})`;
          ctx.lineWidth = 2;
          ctx.shadowColor = `hsla(${c.hue}, 100%, 70%, ${0.75 * a})`;
          ctx.shadowBlur = 18;
          ctx.beginPath();
          ctx.moveTo(-c.w, 0);
          ctx.lineTo(c.w, 0);
          ctx.moveTo(0, -c.h);
          ctx.lineTo(0, c.h);
          ctx.stroke();
        } else {
          ctx.globalCompositeOperation = 'source-over';
          ctx.fillStyle = `hsla(${c.hue}, 100%, 65%, ${0.65 * a})`;
          ctx.shadowColor = 'rgba(0,0,0,0.18)';
          ctx.shadowBlur = 8;
          ctx.shadowOffsetY = 5;
          ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
        }
        ctx.restore();
      }
    }

    // Film grain overlays
    if (fxMode === 6) {
      drawFilmGrain(ctx, W, H, 0.20, 'soft-light');
    } else if (fxMode === 7) {
      drawFilmGrain(ctx, W, H, 0.12, 'overlay');
    }
  }

  function drawPlane(ctx, p) {
    ctx.save();
    ctx.globalAlpha = p.alpha;

    // Slight shadow to lift off white
    ctx.shadowColor = 'rgba(0,0,0,0.16)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 8;

    ctx.fillStyle = p.color;
    fillParallelogram(ctx, p.x, p.y, p.w, p.h, p.skew);

    ctx.restore();
  }

  function fillParallelogram(ctx, x, y, w, h, skew) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w + skew, y + h);
    ctx.lineTo(x + skew, y + h);
    ctx.closePath();
    ctx.fill();
  }

  function strokeParallelogram(ctx, x, y, w, h, skew) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w + skew, y + h);
    ctx.lineTo(x + skew, y + h);
    ctx.closePath();
    ctx.stroke();
  }

  // Highlights library (persistent)
  function loadHighlights() {
    try {
      const raw = localStorage.getItem(HIGHLIGHTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      highlights = Array.isArray(parsed) ? parsed.filter(s => typeof s === 'string') : [];
    } catch (_) {
      highlights = [];
    }
    renderHighlights();
  }

  function saveHighlights() {
    try {
      localStorage.setItem(HIGHLIGHTS_KEY, JSON.stringify(highlights.slice(0, 500)));
    } catch (_) {}
  }

  function renderHighlights() {
    highlightsListEl.innerHTML = '';
    for (let i = 0; i < highlights.length; i++) {
      const text = highlights[i];

      const li = document.createElement('li');
      li.className = 'highlight-item';

      const t = document.createElement('div');
      t.className = 'highlight-text';
      t.textContent = text;

      const rm = document.createElement('button');
      rm.className = 'small-btn';
      rm.textContent = 'Remove';
      rm.addEventListener('click', () => {
        highlights.splice(i, 1);
        saveHighlights();
        renderHighlights();
      });

      li.appendChild(t);
      li.appendChild(rm);
      highlightsListEl.appendChild(li);
    }
  }

  addHighlightBtn.addEventListener('click', () => {
    const v = (highlightInput.value || '').trim();
    if (!v) return;
    highlights.unshift(v);
    if (highlights.length > 500) highlights.length = 500;
    highlightInput.value = '';
    saveHighlights();
    renderHighlights();
    // If playback is running, make sure float scheduling is active
    scheduleFloat();
  });

  highlightInput.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      addHighlightBtn.click();
    }
  });

  toggleFloatBtn.addEventListener('click', () => {
    floatPaused = !floatPaused;
    toggleFloatBtn.textContent = floatPaused ? 'Resume floating' : 'Pause floating';

    // Stop/restart new spawns (existing floating items can finish).
    if (floatPaused) {
      if (floatTimeout) { clearTimeout(floatTimeout); floatTimeout = null; }
    } else {
      scheduleFloat();
    }
  });

  clearHighlightsBtn.addEventListener('click', () => {
    highlights = [];
    saveHighlights();
    renderHighlights();
  });

  function scheduleFloat() {
    // Only schedule if running and not paused and there are highlights.
    if (!userStarted || !deckRunning || liminalActive) return;
    if (playlist.length === 0) return;
    if (floatPaused) return;
    if (!highlights.length) return;

    if (floatTimeout) return; // already scheduled

    const delay = Math.floor(rand(7000, 16000));
    floatTimeout = setTimeout(() => {
      floatTimeout = null;
      spawnFloatingText();
      scheduleFloat();
    }, delay);
  }

  function spawnFloatingText() {
    if (!highlights.length) return;
    const msg = pick(highlights);

    const el = document.createElement('div');
    el.className = 'floating-text';
    el.textContent = msg;

    const top = rand(10, 82);
    el.style.top = `${top}%`;

    const dur = rand(14, 28);
    el.style.animationDuration = `${dur.toFixed(2)}s`;

    // Slight size variance
    const font = rand(18, 28);
    el.style.fontSize = `${font.toFixed(0)}px`;

    floatingLayer.appendChild(el);
    window.setTimeout(() => {
      el.remove();
    }, Math.floor(dur * 1000) + 250);
  }

  // Keep float scheduling in sync with playback/lifecycle
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (floatTimeout) { clearTimeout(floatTimeout); floatTimeout = null; }
    } else {
      scheduleFloat();
    }
  });

  // When liminal activates/deactivates, pause/resume float scheduling
  // Hook float scheduling into liminal open/close:
  const _openLiminal = openLiminal;
  const _closeLiminal = closeLiminal;
  openLiminal = function() {
    if (floatTimeout) { clearTimeout(floatTimeout); floatTimeout = null; }
    _openLiminal();
  };
  closeLiminal = function() {
    _closeLiminal();
    scheduleFloat();
  };

  // Add a class for the current item styling (CSS expects it)
  const style = document.createElement('style');
  style.textContent = `.media-item.current{border-color:rgba(255,255,255,0.34);background:rgba(255,255,255,0.06);}`;
  document.head.appendChild(style);

  // Initialize
  hideAllMedia();
  updateEmptyState();
  renderPlaylist();
  loadHighlights();

})();
