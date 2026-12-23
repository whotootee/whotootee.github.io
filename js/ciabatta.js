/* =========================================================
   🥖 치아바타 뽀모도로 (2001 Flash collage style)
   ========================================================= */

const WAIT_SECONDS = 10; // test mode (change to 1800 for real 30-min pomodoro)

const TOPPINGS = {
    olive:    { label: '올리브' },
    cheese:   { label: '체다치즈' },
    rosemary: { label: '로즈마리' },
    walnut:   { label: '호두' },
    potato:   { label: '감자' },
};

/* 그릇(반죽) 안쪽 좌표: [x%, y%, rotate deg, scale] */
const TOPPING_SLOTS = {
    olive:    [[38, 49, -18, 1.00], [54, 61, 16, 0.90], [64, 46, 6, 1.00]],
    cheese:   [[45, 56, 10, 1.00], [59, 50, -14, 0.95], [35, 63, 20, 0.90]],
    rosemary: [[51, 45, -26, 1.05], [42, 66, 8, 0.85], [65, 58, 22, 0.80]],
    walnut:   [[57, 53, -8, 1.00], [39, 58, 15, 0.92], [50, 68, -20, 0.88]],
    potato:   [[36, 52, 12, 0.95], [62, 64, -10, 1.00], [49, 44, 6, 0.88]],
};

const STAGES = [
    { key: 'MIX',   label: 'MIX',      sub: '반죽 섞는 중…',                      timed: true, weight: 30 },
    { key: 'FOLD',  label: 'FOLD 1/4', sub: '반죽 접기 1/4 — 그릇을 누르세요',   weight: 10 },
    { key: 'FOLD',  label: 'FOLD 2/4', sub: '반죽 접기 2/4 — 그릇을 누르세요',   weight: 10 },
    { key: 'FOLD',  label: 'FOLD 3/4', sub: '반죽 접기 3/4 — 그릇을 누르세요',   weight: 10 },
    { key: 'FOLD',  label: 'FOLD 4/4', sub: '반죽 접기 4/4 — 그릇을 누르세요',   weight: 10 },
    { key: 'SHAPE', label: 'SHAPE',    sub: '모양 잡기 — 반죽을 누르세요',       weight: 10 },
    { key: 'OVEN',  label: 'OVEN',     sub: '오븐에 굽는 중…',                    timed: true, weight: 20 },
    { key: 'DONE',  label: 'DONE!',    sub: '치아바타 완성!',                     weight: 0 },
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
const flourLayer = document.getElementById('flourLayer');
const toppingButtons = document.getElementById('toppingButtons');
const donePanel = document.getElementById('donePanel');
const doneToppings = document.getElementById('doneToppings');
const bakedImg = document.getElementById('bakedImg');
const restartBtn = document.getElementById('restartBtn');

/* ---------- state ---------- */
let stageIndex = 0;
let selected = [];
let shaped = false;
let isLocked = false;

let rafId = null;
let phaseTimeout = null;
let squashTimeout = null;
let flourTimer = null;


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


/* =========================================================
   TOPPINGS
========================================================= */

function renderToppings() {
    toppingsLayer.innerHTML = '';
    Object.keys(TOPPINGS).forEach((id) => {
        if (!selected.includes(id)) return;
        const slots = TOPPING_SLOTS[id] || [];
        slots.forEach(([x, y, rot, scale]) => {
            const img = document.createElement('img');
            img.src = 'img/ciabatta/' + id + '.webp';
            img.alt = '';
            img.className = 'topping';
            img.draggable = false;
            img.style.left = x + '%';
            img.style.top = y + '%';
            img.style.setProperty('--rot', rot + 'deg');
            img.style.setProperty('--scale', String(scale));
            toppingsLayer.appendChild(img);
        });
    });
}

toppingButtons.addEventListener('click', (e) => {
    const btn = e.target.closest('.topping-btn');
    if (!btn) return;

    // 완성된 뒤에는 결과를 바꾸지 않는다 (다시 만들기로 새로 시작)
    if (STAGES[stageIndex].key === 'DONE') return;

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
   DOUGH INTERACTION
========================================================= */

function squashOnly() {
    doughZone.classList.remove('squash');
    void doughZone.offsetWidth;
    doughZone.classList.add('squash');
    clearTimeout(squashTimeout);
    squashTimeout = setTimeout(() => doughZone.classList.remove('squash'), 480);
}

function onDoughTap() {
    const st = STAGES[stageIndex];
    if (!st || isLocked) return;

    if (st.key === 'FOLD') {
        isLocked = true;
        squashOnly();
        playPuff();
        phaseTimeout = setTimeout(() => {
            isLocked = false;
            enterStage(stageIndex + 1);
        }, 400);
        return;
    }

    if (st.key === 'SHAPE') {
        isLocked = true;
        squashOnly();
        playPuff();
        shaped = true;
        doughZone.classList.add('shaped');
        doughZone.classList.remove('tappable');
        stopFlourDust();
        spawnFlourPoof();
        phaseTimeout = setTimeout(() => {
            isLocked = false;
            enterStage(stageIndex + 1);
        }, 650);
        return;
    }

    if (st.key === 'MIX' || st.key === 'OVEN') {
        // 그냥 장난감처럼 눌러보기
        squashOnly();
        playPuff(0.5);
    }
}

doughZone.addEventListener('click', onDoughTap);
doughZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onDoughTap();
    }
});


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
            phaseTimeout = setTimeout(() => {
                if (stageIndex < STAGES.length - 1) enterStage(stageIndex + 1);
            }, 320);
            return;
        }
        rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
}

function enterStage(index) {
    cancelAnimationFrame(rafId);
    clearTimeout(phaseTimeout);
    stopFlourDust();

    stageIndex = index;
    const st = STAGES[index] || STAGES[STAGES.length - 1];
    const base = baseProgress(stageIndex);

    game.dataset.stage = st.key;
    stageText.textContent = st.label;
    stageSub.textContent = st.sub;

    const tappable = st.key === 'FOLD' || (st.key === 'SHAPE' && !shaped);
    doughZone.classList.toggle('tappable', tappable);

    if (st.key === 'FOLD' || st.key === 'SHAPE') {
        timerText.classList.add('idle');
        timerText.textContent = formatTime(0);
        setProgress(base);
    }

    if (st.key === 'SHAPE') {
        startFlourDust();
    }

    if (st.key === 'OVEN') {
        timerText.classList.remove('idle');
    }

    if (st.timed) {
        timerText.classList.remove('idle');
        startPhaseTimer(WAIT_SECONDS, base, st.weight);
    }

    if (st.key === 'DONE') {
        finishGame();
    }
}

function finishGame() {
    cancelAnimationFrame(rafId);
    stopFlourDust();
    flourLayer.innerHTML = '';

    timerText.classList.add('idle');
    timerText.textContent = formatTime(0);
    setProgress(100);
    stageText.textContent = 'DONE!';
    stageSub.textContent = '치아바타 완성!';
    doughZone.classList.remove('tappable');

    const labels = Object.keys(TOPPINGS)
        .filter((id) => selected.includes(id))
        .map((id) => TOPPINGS[id].label);
    doneToppings.textContent = '토핑: ' + (labels.length ? labels.join(' · ') : '플레인');

    donePanel.hidden = false;

    // pop-in animation 다시 재생
    bakedImg.style.animation = 'none';
    void bakedImg.offsetWidth;
    bakedImg.style.animation = '';

    playChime();
}

function resetGame() {
    cancelAnimationFrame(rafId);
    clearTimeout(phaseTimeout);
    clearTimeout(squashTimeout);
    stopFlourDust();
    flourLayer.innerHTML = '';

    selected = [];
    shaped = false;
    isLocked = false;

    document.querySelectorAll('.topping-btn').forEach((b) => {
        b.setAttribute('aria-pressed', 'false');
    });
    renderToppings();

    doughZone.classList.remove('shaped', 'squash', 'tappable');
    donePanel.hidden = true;

    enterStage(0);
}

restartBtn.addEventListener('click', resetGame);


/* =========================================================
   INIT
========================================================= */

renderToppings();
enterStage(0);
