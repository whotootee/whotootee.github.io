/* =========================================================
   🥖 치아바타 뽀모도로 v2 (2001 Flash collage style)
   START 화면 · 5가지 기본 재료 · 토핑 잠금 · 낱개 토핑 ·
   4방향 스트레치&폴드 애니메이션
   ========================================================= */

const WAIT_SECONDS = 10; // test mode (change to 1800 for real 30-min pomodoro)

const TOPPINGS = {
    olive:    { label: '올리브' },
    cheese:   { label: '체다치즈' },
    rosemary: { label: '로즈마리' },
    walnut:   { label: '호두' },
    potato:   { label: '감자' },
};

/* single-piece sprites (generated cutouts) + scatter counts (6~9 per topping) */
const PIECE_IMAGES = {
    olive:    'piece_olive.webp',
    cheese:   'piece_cheese.webp',
    rosemary: 'piece_rosemary.webp',
    walnut:   'piece_walnut.webp',
    potato:   'piece_potato.webp',
};

const PIECE_COUNTS = {
    olive: 8,
    cheese: 7,
    rosemary: 6,
    walnut: 7,
    potato: 8,
};

const BASE_INGREDIENTS = {
    flour: { label: '밀가루' },
    water: { label: '물' },
    honey: { label: '꿀' },
    yeast: { label: '이스트' },
    salt:  { label: '소금' },
};

/* Cooking Mama-style 4 directional pulls per FOLD stage */
const FOLD_DIRS = [
    { key: 'up',    arrow: '↑', text: '위로 잡아당겨 접기' },
    { key: 'right', arrow: '→', text: '오른쪽으로 잡아당겨 접기' },
    { key: 'down',  arrow: '↓', text: '아래로 잡아당겨 접기' },
    { key: 'left',  arrow: '←', text: '왼쪽으로 잡아당겨 접기' },
];

const DIR_VEC = {
    up:    [0, -1],
    right: [1, 0],
    down:  [0, 1],
    left:  [-1, 0],
};

const POP_WORDS = ['좋아!', '쭉!', '쫀득!', '완벽!'];

const FOLD_DRAG_THRESHOLD = 64; // px of drag for a full stretch

const STAGES = [
    { key: 'MIX',   label: 'MIX',      sub: '5가지 재료를 모두 넣으세요',               weight: 10 },
    { key: 'REST',  label: 'REST 1/4', sub: '발효 1/4 — 반죽을 쉬게 두세요',            timed: true, weight: 10 },
    { key: 'FOLD',  label: 'FOLD 1/3', sub: '반죽 접기 1/3',                          foldIndex: 1, weight: 10 },
    { key: 'REST',  label: 'REST 2/4', sub: '발효 2/4 — 반죽을 쉬게 두세요',            timed: true, weight: 10 },
    { key: 'FOLD',  label: 'FOLD 2/3', sub: '반죽 접기 2/3',                          foldIndex: 2, weight: 10 },
    { key: 'REST',  label: 'REST 3/4', sub: '발효 3/4 — 반죽을 쉬게 두세요',            timed: true, weight: 10 },
    { key: 'FOLD',  label: 'FOLD 3/3', sub: '반죽 접기 3/3',                          foldIndex: 3, weight: 10 },
    { key: 'REST',  label: 'REST 4/4', sub: '발효 4/4 — 마지막 휴지',                   timed: true, weight: 10 },
    { key: 'SHAPE', label: 'SHAPE',    sub: '밀가루를 뿌리고 반죽을 눌러 모양 잡기',     weight: 5 },
    { key: 'OVEN',  label: 'OVEN',     sub: '오븐에 굽는 중…',                        timed: true, weight: 15 },
    { key: 'DONE',  label: 'DONE!',    sub: '치아바타 완성!',                          weight: 0 },
];

/* ---------- DOM ---------- */
const game = document.getElementById('game');
const stage = document.getElementById('stage');
const timerText = document.getElementById('timerText');
const progressBar = document.getElementById('progressBar');
const progressFill = document.getElementById('progressFill');
const stageText = document.getElementById('stageText');
const stageSub = document.getElementById('stageSub');
const doughZone = document.getElementById('doughZone');
const toppingsLayer = document.getElementById('toppingsLayer');
const mixFx = document.getElementById('mixFx');
const foldArrow = document.getElementById('foldArrow');
const foldHint = document.getElementById('foldHint');
const foldHintText = document.getElementById('foldHintText');
const foldHintCount = document.getElementById('foldHintCount');
const flourLayer = document.getElementById('flourLayer');
const toppingButtons = document.getElementById('toppingButtons');
const tray = document.getElementById('tray');
const trayNote = document.getElementById('trayNote');
const mixPanel = document.getElementById('mixPanel');
const mixChips = document.getElementById('mixChips');
const mixCount = document.getElementById('mixCount');
const mixStartBtn = document.getElementById('mixStartBtn');
const donePanel = document.getElementById('donePanel');
const doneToppings = document.getElementById('doneToppings');
const bakedImg = document.getElementById('bakedImg');
const restartBtn = document.getElementById('restartBtn');
const startOverlay = document.getElementById('startOverlay');
const startBtn = document.getElementById('startBtn');

/* ---------- state ---------- */
let stageIndex = 0;
let selected = [];
let selectedIngredients = [];
let shaped = false;
let isLocked = false;

let layout = {};

let rafId = null;
let squashTimeout = null;
let flourTimer = null;

let foldPullIndex = 0;
let foldAnimating = false;
let foldDragging = false;
let foldDragStart = null;
let foldDragPull = 0;

/* pending deferred callbacks (cleared on every stage change / reset) */
const pendingTimers = new Set();

function later(ms, fn) {
    const id = setTimeout(() => {
        pendingTimers.delete(id);
        fn();
    }, ms);
    pendingTimers.add(id);
    return id;
}

function clearLater() {
    pendingTimers.forEach((id) => clearTimeout(id));
    pendingTimers.clear();
}


/* =========================================================
   AUDIO (Web Audio — 조용히 실패해도 절대 에러 없음)
========================================================= */

let audioCtx = null;

function getAudioCtx() {
    try {
        if (!audioCtx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            audioCtx = new AC();
        }
        if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
        }
        return audioCtx;
    } catch (e) {
        return null;
    }
}

function playPuff(volume = 1) {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const t = ctx.currentTime;

        // "푸프" 노이즈
        const len = Math.floor(ctx.sampleRate * 0.16);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;

        const filt = ctx.createBiquadFilter();
        filt.type = 'lowpass';
        filt.frequency.setValueAtTime(1300, t);
        filt.frequency.exponentialRampToValueAtTime(180, t + 0.16);

        const g = ctx.createGain();
        g.gain.setValueAtTime(0.42 * volume, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);

        src.connect(filt);
        filt.connect(g);
        g.connect(ctx.destination);
        src.start(t);

        // 둔탁한 thump
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(150, t);
        osc.frequency.exponentialRampToValueAtTime(58, t + 0.13);

        const og = ctx.createGain();
        og.gain.setValueAtTime(0.32 * volume, t);
        og.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

        osc.connect(og);
        og.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.18);
    } catch (e) { /* 조용히 무시 */ }
}

function playPop() {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(420, t);
        osc.frequency.exponentialRampToValueAtTime(760, t + 0.06);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.10, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.1);
    } catch (e) { /* 조용히 무시 */ }
}

function playStretch() {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(170, t);
        osc.frequency.exponentialRampToValueAtTime(330, t + 0.17);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.10, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.21);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.23);
    } catch (e) { /* 조용히 무시 */ }
}

function playChime() {
    try {
        const ctx = getAudioCtx();
        if (!ctx) return;
        const t = ctx.currentTime;
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
            const osc = ctx.createOscillator();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, t + i * 0.11);
            const g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t + i * 0.11);
            g.gain.linearRampToValueAtTime(0.16, t + i * 0.11 + 0.02);
            g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.11 + 0.3);
            osc.connect(g);
            g.connect(ctx.destination);
            osc.start(t + i * 0.11);
            osc.stop(t + i * 0.11 + 0.32);
        });
    } catch (e) { /* 조용히 무시 */ }
}


/* =========================================================
   HELPERS
========================================================= */

function formatTime(remainMs) {
    const totalSec = Math.max(0, Math.ceil(remainMs / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function baseProgress(index) {
    let sum = 0;
    for (let i = 0; i < index; i++) sum += STAGES[i].weight || 0;
    return sum;
}

function setProgress(pct) {
    const clamped = Math.max(0, Math.min(100, pct));
    progressFill.style.width = clamped + '%';
    progressBar.setAttribute('aria-valuenow', String(Math.round(clamped)));
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/* Scatter 6~9 single pieces per topping organically inside the dough ellipse.
   Uses a jittered + rotated hex lattice (random subset) so the pieces are always
   well separated — no clumping, no overlapping piles. */
function generateLayout(seed) {
    const rnd = mulberry32(seed);
    const out = {};
    const ids = Object.keys(TOPPINGS);
    const total = ids.reduce((sum, id) => sum + PIECE_COUNTS[id], 0);

    const cx = 51, cy = 55.5, rx = 28.5, ry = 18.0;
    const aspect = 1.198; // dough-zone aspect ratio (720/601)
    const a = rx * aspect;  // ellipse half-width in physical units
    const b = ry;

    const theta = -0.35 + rnd() * 0.7;
    const cosT = Math.cos(theta), sinT = Math.sin(theta);

    let pts = [];
    for (let spacing = 6.9; spacing >= 4.2; spacing -= 0.3) {
        pts = [];
        const colStep = spacing;
        const rowStep = spacing * Math.sqrt(3) / 2;
        const maxIv = Math.ceil(b / rowStep) + 1;
        const maxIu = Math.ceil(a / colStep) + 1;
        const jitterR = spacing * 0.16;

        for (let iv = -maxIv; iv <= maxIv; iv++) {
            const v0 = iv * rowStep;
            const offset = (Math.abs(iv) % 2) ? colStep / 2 : 0;
            for (let iu = -maxIu; iu <= maxIu; iu++) {
                const u0 = iu * colStep + offset;
                const u = u0 * cosT - v0 * sinT;
                const v = u0 * sinT + v0 * cosT;
                if ((u * u) / (a * a) + (v * v) / (b * b) > 0.88) continue;

                const ja = rnd() * Math.PI * 2;
                const jr = Math.sqrt(rnd()) * jitterR;
                const ju = u + Math.cos(ja) * jr;
                const jv = v + Math.sin(ja) * jr;
                if ((ju * ju) / (a * a) + (jv * jv) / (b * b) > 0.95) continue;

                pts.push({ x: cx + ju / aspect, y: cy + jv });
            }
        }
        if (pts.length >= total) break;
    }

    // shuffle so every topping gets a random, even spread over the lattice
    for (let i = pts.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        const tmp = pts[i]; pts[i] = pts[j]; pts[j] = tmp;
    }

    let cursor = 0;
    ids.forEach((id) => {
        out[id] = [];
        const count = PIECE_COUNTS[id];
        for (let i = 0; i < count; i++) {
            let p = pts[cursor];
            cursor++;
            if (!p) {
                const ang = rnd() * Math.PI * 2;
                const rad = Math.sqrt(rnd()) * 0.85;
                p = { x: cx + Math.cos(ang) * rx * rad, y: cy + Math.sin(ang) * ry * rad };
            }
            const rot = Math.round((rnd() * 360 - 180) * 10) / 10;
            const scale = Math.round((0.78 + rnd() * 0.42) * 100) / 100;
            out[id].push({
                x: Math.round(p.x * 10) / 10,
                y: Math.round(p.y * 10) / 10,
                rot: rot,
                scale: scale,
            });
        }
    });

    return out;
}


/* =========================================================
   TOPPINGS (bottom panel + scattered pieces)
========================================================= */

function renderToppings() {
    toppingsLayer.innerHTML = '';
    Object.keys(TOPPINGS).forEach((id) => {
        if (!selected.includes(id)) return;
        const pieces = layout[id] || [];
        pieces.forEach((p) => {
            const img = document.createElement('img');
            img.src = 'img/ciabatta/' + PIECE_IMAGES[id];
            img.alt = '';
            img.className = 'topping';
            img.dataset.topping = id;
            img.draggable = false;
            img.style.left = p.x + '%';
            img.style.top = p.y + '%';
            img.style.setProperty('--rot', p.rot + 'deg');
            img.style.setProperty('--scale', String(p.scale));
            toppingsLayer.appendChild(img);
        });
    });
}

function setToppingsLocked(locked) {
    tray.classList.toggle('locked', locked);
    document.querySelectorAll('.topping-btn').forEach((b) => {
        b.disabled = locked;
        b.setAttribute('aria-disabled', locked ? 'true' : 'false');
    });
}

function updateTrayNote() {
    const key = game.dataset.stage;
    if (key === 'MIX') {
        trayNote.textContent = '토핑 선택 가능 — 재료 섞는 동안만 바꿀 수 있어요';
    } else if (key === 'START') {
        trayNote.textContent = 'START를 누르면 토핑을 고를 수 있어요';
    } else if (key === 'DONE') {
        trayNote.textContent = '완성! 다시 만들기를 누르면 토핑을 다시 고를 수 있어요';
    } else {
        trayNote.textContent = '발효 중 — 토핑 변경 불가';
    }
}

toppingButtons.addEventListener('click', (e) => {
    const btn = e.target.closest('.topping-btn');
    if (!btn || btn.disabled) return;

    // ONLY during MIX can toppings be toggled
    if (game.dataset.stage !== 'MIX' || STAGES[stageIndex].key !== 'MIX') return;

    const id = btn.dataset.topping;
    if (!TOPPINGS[id]) return;

    if (selected.includes(id)) {
        selected = selected.filter((x) => x !== id);
        btn.setAttribute('aria-pressed', 'false');
    } else {
        selected.push(id);
        btn.setAttribute('aria-pressed', 'true');
        playPop();
    }
    renderToppings();
});


/* =========================================================
   MIX — 5 base ingredients
========================================================= */

function updateMixUI() {
    mixChips.querySelectorAll('.mix-chip').forEach((btn) => {
        const added = selectedIngredients.includes(btn.dataset.ingredient);
        btn.setAttribute('aria-pressed', added ? 'true' : 'false');
        btn.disabled = added;
    });
    const total = Object.keys(BASE_INGREDIENTS).length;
    mixCount.textContent = selectedIngredients.length + '/' + total;
    mixStartBtn.disabled = selectedIngredients.length < total;
}

function spawnIngredientFx(id) {
    const rect = doughZone.getBoundingClientRect();
    const spread = rect.width || 300;

    const configs = {
        flour: { count: 18, cls: 'fx-flour', size: [7, 16],  dist: [0.10, 0.34], dur: [0.55, 0.95], up: 0.12 },
        water: { count: 12, cls: 'fx-water', size: [6, 12],  dist: [0.12, 0.32], dur: [0.50, 0.80], up: 0.26 },
        honey: { count: 7,  cls: 'fx-honey', size: [12, 20], dist: [0.05, 0.22], dur: [0.60, 0.95], up: 0.08 },
        yeast: { count: 20, cls: 'fx-yeast', size: [3, 6],   dist: [0.08, 0.30], dur: [0.50, 0.85], up: 0.10 },
        salt:  { count: 18, cls: 'fx-salt',  size: [4, 7],   dist: [0.08, 0.30], dur: [0.50, 0.85], up: 0.10 },
    };
    const c = configs[id];
    if (!c) return;

    for (let i = 0; i < c.count; i++) {
        const p = document.createElement('span');
        p.className = 'fx-particle ' + c.cls;

        const size = c.size[0] + Math.random() * (c.size[1] - c.size[0]);
        const ang = Math.random() * Math.PI * 2;
        const dist = (c.dist[0] + Math.random() * (c.dist[1] - c.dist[0])) * spread;
        const dx = Math.cos(ang) * dist;
        const dy = Math.sin(ang) * dist * 0.65 - c.up * spread * (0.4 + Math.random() * 0.8);
        const dur = c.dur[0] + Math.random() * (c.dur[1] - c.dur[0]);

        p.style.setProperty('--size', size.toFixed(1) + 'px');
        p.style.setProperty('--dx', dx.toFixed(0) + 'px');
        p.style.setProperty('--dy', dy.toFixed(0) + 'px');
        p.style.setProperty('--dur', dur.toFixed(2) + 's');
        p.style.setProperty('--delay', (Math.random() * 0.1).toFixed(2) + 's');
        p.style.setProperty('--s', (0.8 + Math.random() * 0.6).toFixed(2));

        p.addEventListener('animationend', () => p.remove());
        mixFx.appendChild(p);
    }

    // tiny bowl jiggle as the ingredient lands
    squashBody();
}

mixChips.addEventListener('click', (e) => {
    const btn = e.target.closest('.mix-chip');
    if (!btn || btn.disabled) return;
    if (game.dataset.stage !== 'MIX' || STAGES[stageIndex].key !== 'MIX') return;

    const id = btn.dataset.ingredient;
    if (!BASE_INGREDIENTS[id] || selectedIngredients.includes(id)) return;

    selectedIngredients.push(id);
    spawnIngredientFx(id);
    playPop();
    updateMixUI();
});

mixStartBtn.addEventListener('click', () => {
    if (mixStartBtn.disabled) return;
    if (game.dataset.stage !== 'MIX' || STAGES[stageIndex].key !== 'MIX') return;

    playPuff(0.9);
    const base = baseProgress(stageIndex);
    setProgress(base + STAGES[stageIndex].weight);
    enterStage(stageIndex + 1); // → REST 1/4 (toppings lock here)
});


/* =========================================================
   FLOUR PARTICLES (SHAPE stage)
========================================================= */

function stopFlourDust() {
    if (flourTimer) {
        clearInterval(flourTimer);
        flourTimer = null;
    }
}

function startFlourDust() {
    stopFlourDust();
    spawnFlourDust(8);
    flourTimer = setInterval(() => spawnFlourDust(3), 200);
}

function spawnFlourDust(count) {
    for (let i = 0; i < count; i++) {
        const p = document.createElement('span');
        p.className = 'flour-particle';
        const size = 3 + Math.random() * 5;
        p.style.setProperty('--x', (Math.random() * 100).toFixed(1) + '%');
        p.style.setProperty('--y', (Math.random() * 38).toFixed(1) + '%');
        p.style.setProperty('--size', size.toFixed(1) + 'px');
        p.style.setProperty('--dx', ((Math.random() - 0.5) * 60).toFixed(0) + 'px');
        p.style.setProperty('--dy', (90 + Math.random() * 150).toFixed(0) + 'px');
        p.style.setProperty('--dur', (1.1 + Math.random() * 0.9).toFixed(2) + 's');
        p.addEventListener('animationend', () => p.remove());
        flourLayer.appendChild(p);
    }
}

function spawnFlourPoof() {
    for (let i = 0; i < 24; i++) {
        const p = document.createElement('span');
        p.className = 'flour-particle';
        const size = 4 + Math.random() * 7;
        const angle = Math.random() * Math.PI * 2;
        const dist = 40 + Math.random() * 130;
        p.style.setProperty('--x', (50 + (Math.random() - 0.5) * 20).toFixed(1) + '%');
        p.style.setProperty('--y', (48 + (Math.random() - 0.5) * 16).toFixed(1) + '%');
        p.style.setProperty('--size', size.toFixed(1) + 'px');
        p.style.setProperty('--dx', (Math.cos(angle) * dist).toFixed(0) + 'px');
        p.style.setProperty('--dy', (Math.sin(angle) * dist * 0.7 - 40).toFixed(0) + 'px');
        p.style.setProperty('--dur', (0.55 + Math.random() * 0.5).toFixed(2) + 's');
        p.addEventListener('animationend', () => p.remove());
        flourLayer.appendChild(p);
    }
}


/* =========================================================
   DOUGH INTERACTION (SHAPE / playful taps)
========================================================= */

function squashBody() {
    doughZone.classList.remove('squash');
    void doughZone.offsetWidth;
    doughZone.classList.add('squash');
    clearTimeout(squashTimeout);
    squashTimeout = setTimeout(() => doughZone.classList.remove('squash'), 480);
}

function showPopWord(text) {
    doughZone.querySelectorAll('.pop-word').forEach((el) => el.remove());
    const span = document.createElement('span');
    span.className = 'pop-word';
    span.textContent = text;
    span.addEventListener('animationend', () => span.remove());
    doughZone.appendChild(span);
    later(820, () => span.remove());
}

function onDoughActivate() {
    const st = STAGES[stageIndex];
    if (!st) return;
    if (game.dataset.stage === 'FOLD') return; // handled by pointer events

    if (st.key === 'SHAPE' && !shaped && !isLocked) {
        isLocked = true;
        playPuff();
        shaped = true;
        doughZone.classList.add('shaped');
        doughZone.classList.remove('tappable');
        stopFlourDust();
        spawnFlourPoof();
        squashBody();
        const base = baseProgress(stageIndex);
        setProgress(base + st.weight);
        later(700, () => {
            isLocked = false;
            enterStage(stageIndex + 1);
        });
        return;
    }

    if (st.key === 'MIX' || st.key === 'OVEN') {
        // 그냥 장난감처럼 눌러보기
        squashBody();
        playPuff(0.5);
    }
}

doughZone.addEventListener('click', onDoughActivate);

doughZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (game.dataset.stage === 'FOLD') triggerFold();
        else onDoughActivate();
    }
});


/* =========================================================
   FOLD — Cooking Mama-style 4-direction stretch & fold
========================================================= */

function beginFoldStage() {
    foldPullIndex = 0;
    foldAnimating = false;
    foldDragging = false;
    foldDragPull = 0;
    foldDragStart = null;
    showFoldCue();
}

function showFoldCue() {
    const dir = FOLD_DIRS[foldPullIndex];
    const st = STAGES[stageIndex];

    doughZone.classList.remove('fold-up', 'fold-right', 'fold-down', 'fold-left', 'fold-stretch', 'fold-back', 'squash');
    doughZone.style.setProperty('--pull', '0');
    doughZone.classList.add('tappable');

    foldArrow.hidden = false;
    foldArrow.className = 'fold-arrow arrow-' + dir.key;
    foldArrow.textContent = dir.arrow;

    foldHint.hidden = false;
    foldHintText.textContent = dir.arrow + ' ' + dir.text;
    foldHintCount.textContent = (foldPullIndex + 1) + '/4';

    stageSub.textContent = '접기 ' + st.foldIndex + '/3 — ' + dir.text;
}

function triggerFold() {
    if (foldAnimating) return;
    if (game.dataset.stage !== 'FOLD' || STAGES[stageIndex].key !== 'FOLD') return;

    const dir = FOLD_DIRS[foldPullIndex];
    foldAnimating = true;
    foldDragging = false;
    foldDragStart = null;

    doughZone.classList.remove('tappable', 'fold-back', 'squash');
    doughZone.classList.add('fold-stretch', 'fold-' + dir.key);
    void doughZone.offsetWidth;
    doughZone.style.setProperty('--pull', '1');
    foldArrow.hidden = true;
    foldHint.hidden = true;
    playStretch();

    // hold stretched → fold smoothly back over the center with squash + pop word
    later(230, () => {
        if (game.dataset.stage !== 'FOLD') return;
        doughZone.classList.add('fold-back');
        doughZone.style.setProperty('--pull', '0');
        doughZone.classList.remove('squash');
        void doughZone.offsetWidth;
        doughZone.classList.add('squash');
        playPuff(1);
        showPopWord(POP_WORDS[Math.min(foldPullIndex, POP_WORDS.length - 1)]);
    });

    later(650, () => {
        if (game.dataset.stage !== 'FOLD') return;
        doughZone.classList.remove('fold-back', 'fold-stretch', 'fold-' + dir.key, 'squash');
        doughZone.style.setProperty('--pull', '0');
        foldAnimating = false;

        const st = STAGES[stageIndex];
        const base = baseProgress(stageIndex);

        if (foldPullIndex < FOLD_DIRS.length - 1) {
            foldPullIndex++;
            setProgress(base + st.weight * (foldPullIndex / FOLD_DIRS.length));
            showFoldCue();
        } else {
            // 4/4 done → puff dough bigger/rounder, then next REST countdown
            setProgress(base + st.weight);
            foldArrow.hidden = true;
            foldHint.hidden = true;
            doughZone.classList.remove('tappable');
            puffDough();
            playChime();
            later(560, () => enterStage(stageIndex + 1));
        }
    });
}

function puffDough() {
    doughZone.classList.add('puffed');
    doughZone.classList.remove('squash');
    void doughZone.offsetWidth;
    doughZone.classList.add('squash');
    later(500, () => doughZone.classList.remove('squash'));
}

function onFoldPointerDown(e) {
    if (game.dataset.stage !== 'FOLD' || foldAnimating) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    foldDragging = true;
    foldDragStart = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    foldDragPull = 0;

    const dir = FOLD_DIRS[foldPullIndex];
    doughZone.classList.remove('fold-back', 'squash');
    doughZone.classList.add('fold-stretch', 'fold-' + dir.key);
    doughZone.style.setProperty('--pull', '0');

    try { doughZone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
}

function onFoldPointerMove(e) {
    if (!foldDragging || foldAnimating) return;
    if (!foldDragStart) return;

    const dir = FOLD_DIRS[foldPullIndex];
    const vec = DIR_VEC[dir.key];
    const dx = e.clientX - foldDragStart.x;
    const dy = e.clientY - foldDragStart.y;
    const along = dx * vec[0] + dy * vec[1];

    const pull = Math.max(0, Math.min(1, along / FOLD_DRAG_THRESHOLD));
    foldDragPull = pull;
    doughZone.style.setProperty('--pull', pull.toFixed(3));
}

function onFoldPointerUp(e) {
    if (!foldDragging || foldAnimating) return;
    if (!foldDragStart) return;

    foldDragging = false;
    try { doughZone.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }

    const dir = FOLD_DIRS[foldPullIndex];
    const vec = DIR_VEC[dir.key];
    const dx = e.clientX - foldDragStart.x;
    const dy = e.clientY - foldDragStart.y;
    const dist = Math.hypot(dx, dy);
    const along = dx * vec[0] + dy * vec[1];

    const isTap = dist < 14;
    const isGoodDrag = along >= 26 && along >= dist * 0.55;

    foldDragStart = null;

    if (isTap || isGoodDrag) {
        triggerFold();
    } else {
        // wrong way / too short — bounce back without advancing
        doughZone.classList.remove('fold-stretch', 'fold-' + dir.key, 'fold-back', 'squash');
        doughZone.style.setProperty('--pull', '0');
    }
}

function onFoldPointerCancel() {
    if (!foldDragging) return;
    foldDragging = false;
    foldDragStart = null;
    if (foldAnimating) return;

    const dir = FOLD_DIRS[foldPullIndex];
    doughZone.classList.remove('fold-stretch', 'fold-' + dir.key, 'fold-back', 'squash');
    doughZone.style.setProperty('--pull', '0');
}

doughZone.addEventListener('pointerdown', onFoldPointerDown);
doughZone.addEventListener('pointermove', onFoldPointerMove);
doughZone.addEventListener('pointerup', onFoldPointerUp);
doughZone.addEventListener('pointercancel', onFoldPointerCancel);


/* =========================================================
   STAGE MACHINE
========================================================= */

function startPhaseTimer(seconds, base, weight) {
    const startAt = performance.now();
    const endAt = startAt + seconds * 1000;
    timerText.textContent = formatTime(seconds * 1000);

    let lastText = timerText.textContent;

    const tick = () => {
        const now = performance.now();
        const remain = Math.max(0, endAt - now);
        const text = formatTime(remain);
        if (text !== lastText) {
            timerText.textContent = text;
            lastText = text;
        }
        const frac = 1 - remain / (seconds * 1000);
        setProgress(base + weight * frac);

        if (remain <= 0) {
            setProgress(base + weight);
            later(320, () => {
                if (stageIndex < STAGES.length - 1) enterStage(stageIndex + 1);
            });
            return;
        }
        rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
}

function enterStage(index) {
    cancelAnimationFrame(rafId);
    clearLater();
    stopFlourDust();

    // clear any fold / pop-word visuals
    foldAnimating = false;
    foldDragging = false;
    foldDragStart = null;
    foldDragPull = 0;
    doughZone.classList.remove('fold-up', 'fold-right', 'fold-down', 'fold-left', 'fold-stretch', 'fold-back', 'squash', 'tappable');
    doughZone.style.setProperty('--pull', '0');
    doughZone.querySelectorAll('.pop-word').forEach((el) => el.remove());
    foldArrow.hidden = true;
    foldHint.hidden = true;

    stageIndex = index;
    const st = STAGES[index] || STAGES[STAGES.length - 1];
    const base = baseProgress(stageIndex);

    game.dataset.stage = st.key;
    stageText.textContent = st.label;
    stageSub.textContent = st.sub;

    mixPanel.hidden = st.key !== 'MIX';
    donePanel.hidden = st.key !== 'DONE';

    // Toppings only editable in MIX; locked from 반죽 시작! until 다시 만들기
    const inMix = st.key === 'MIX';
    setToppingsLocked(!inMix);
    updateTrayNote();

    timerText.classList.remove('idle');

    if (st.key === 'MIX') {
        timerText.classList.add('idle');
        timerText.textContent = formatTime(0);
        setProgress(base);
        updateMixUI();
        return;
    }

    if (st.key === 'FOLD') {
        timerText.classList.add('idle');
        timerText.textContent = formatTime(0);
        setProgress(base);
        beginFoldStage();
        return;
    }

    if (st.key === 'SHAPE') {
        timerText.classList.add('idle');
        timerText.textContent = formatTime(0);
        setProgress(base);
        doughZone.classList.toggle('tappable', !shaped);
        startFlourDust();
        return;
    }

    if (st.key === 'DONE') {
        finishGame();
        return;
    }

    // timed stages: REST / OVEN (both use WAIT_SECONDS)
    startPhaseTimer(WAIT_SECONDS, base, st.weight);
}

function finishGame() {
    cancelAnimationFrame(rafId);
    clearLater();
    stopFlourDust();
    flourLayer.innerHTML = '';
    mixFx.innerHTML = '';

    timerText.classList.add('idle');
    timerText.textContent = formatTime(0);
    setProgress(100);
    stageText.textContent = 'DONE!';
    stageSub.textContent = '치아바타 완성!';
    doughZone.classList.remove('tappable');
    foldArrow.hidden = true;
    foldHint.hidden = true;
    mixPanel.hidden = true;

    const labels = Object.keys(TOPPINGS)
        .filter((id) => selected.includes(id))
        .map((id) => TOPPINGS[id].label);
    doneToppings.textContent = '토핑: ' + (labels.length ? labels.join(' · ') : '플레인');

    setToppingsLocked(true);
    updateTrayNote();

    donePanel.hidden = false;

    // pop-in animation 다시 재생
    bakedImg.style.animation = 'none';
    void bakedImg.offsetWidth;
    bakedImg.style.animation = '';

    playChime();
}

function resetGame() {
    cancelAnimationFrame(rafId);
    clearLater();
    clearTimeout(squashTimeout);
    stopFlourDust();
    flourLayer.innerHTML = '';
    mixFx.innerHTML = '';

    selected = [];
    selectedIngredients = [];
    shaped = false;
    isLocked = false;

    foldPullIndex = 0;
    foldAnimating = false;
    foldDragging = false;
    foldDragStart = null;
    foldDragPull = 0;

    layout = generateLayout(((Date.now() & 0xfffff) + 17) >>> 0);

    document.querySelectorAll('.topping-btn').forEach((b) => {
        b.setAttribute('aria-pressed', 'false');
    });
    renderToppings();

    doughZone.classList.remove('shaped', 'squash', 'tappable', 'puffed', 'fold-up', 'fold-right', 'fold-down', 'fold-left', 'fold-stretch', 'fold-back');
    doughZone.style.setProperty('--pull', '0');
    doughZone.querySelectorAll('.pop-word').forEach((el) => el.remove());
    foldArrow.hidden = true;
    foldHint.hidden = true;
    donePanel.hidden = true;

    updateMixUI();
    enterStage(0);
}

restartBtn.addEventListener('click', resetGame);


/* =========================================================
   START SCREEN + INIT
========================================================= */

function showStartScreen() {
    cancelAnimationFrame(rafId);
    clearLater();
    stopFlourDust();

    stageIndex = 0;
    game.dataset.stage = 'START';
    stageText.textContent = 'START';
    stageSub.textContent = '시작 버튼을 누르세요';
    timerText.classList.add('idle');
    timerText.textContent = formatTime(WAIT_SECONDS * 1000);
    setProgress(0);

    startOverlay.hidden = false;
    mixPanel.hidden = true;
    donePanel.hidden = true;
    foldArrow.hidden = true;
    foldHint.hidden = true;
    doughZone.classList.remove('tappable', 'shaped', 'puffed', 'squash');

    setToppingsLocked(true);
    updateTrayNote();
    updateMixUI();
}

startBtn.addEventListener('click', () => {
    // Unlock Web Audio cleanly on the user gesture
    try {
        const ctx = getAudioCtx();
        if (ctx && ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
        }
    } catch (e) { /* 조용히 무시 */ }
    playPop();

    startOverlay.hidden = true;
    resetGame(); // enters MIX
});

layout = generateLayout(20261223);
renderToppings();
showStartScreen();
