/* =========================
   구피 어항 게임 (guppy.js) v6
   - 방문자마다 새 어항 (완전 클라이언트 로컬)
   - 시작 전 안내 창 [확인] 후에만 시간이 흐름
   - 성체 노란 암컷 구피 1마리로 시작
   - 10초마다 출산 / 60초면 새끼가 성체로 성장
   - 성체 80마리: 과밀로 인한 산소 부족 알림 창 (수초를 제거하세요)
   - 성체 120마리: 모든 구피가 뒤집혀 수면에 둥둥 부유 (전멸)
   - 생존 시간·이름 기록은 전멸했을 때만 표시 (플레이 중에는 타이머 없음)
   - 기록 저장: Firestore guppy_records 우선, 읽기/쓰기 거부 시 localStorage 폴백
   - 무테 실사 유리 어항(tank_rimless.webp) 안쪽 영역(자갈 앞쪽 표면 위까지)에서 헤엄
   - 수초는 자갈 뒷선~앞쪽 깊이(depth)에 골고루 심고, 앞쪽일수록 크게 + Y 깊이로 z-index 정렬
   - 수초 제거: 가장 최근에 심은 수초 1개 제거, 그 수초에 숨던 새끼는 노출
   - 어미는 수초 밖 새끼를 어항 어디서든 찾아 쫓고 잡아먹음 (수초 0개면 개체수 유지 불가)
   - 새끼는 수초로 피신해 숨음 (수초 안에서는 먹히지 않음)
========================= */

(function () {
    'use strict';

    // ---- 게임 규칙 ----
    var BIRTH_INTERVAL_MS = 10000;   // 성체 암컷 1마리당 출산 간격
    var GROW_MS = 60000;             // 새끼가 성체로 자라는 시간
    var ADULT_WARN = 80;             // 과밀 산소 부족 알림 기준 성체 마릿수
    var ADULT_FLOAT = 120;           // 전멸 부유 기준 성체 마릿수
    var MAX_PLANTS = 30;             // 심을 수 있는 수초 최대 개수
    var BIRTH_MIN = 1;               // 한 번에 낳는 새끼 수 (최소)
    var BIRTH_MAX = 2;               // 한 번에 낳는 새끼 수 (최대)
    var FLOAT_RISE_MIN = 0.7;        // 전멸 부유 때 수면으로 떠오르는 시간 (최소, 초)
    var FLOAT_RISE_MAX = 1.2;        // 전멸 부유 때 수면으로 떠오르는 시간 (최대, 초)
    var NEWBORN_GRACE_MS = 800;      // 갓 태어난 새끼가 잡아먹히지 않는 유예 시간 (0.8초)
    var POST_BIRTH_REST_MS = 450;    // 출산 직후 포식 재개까지의 짧은 휴식 (0.45초)
    var EAT_COOLDOWN_MIN = 0.25;     // 한 마리 먹은 뒤 다음 사냥까지
    var EAT_COOLDOWN_MAX = 0.5;
    var ESCAPE_COOLDOWN_MIN = 0.15;  // 놓친 새끼가 수초에 숨었을 때 재탐색까지
    var ESCAPE_COOLDOWN_MAX = 0.35;
    var CHASE_LIMIT_S = 8;           // 한 새끼를 쫓는 최대 시간
    var SIGHT_FRAC = 1.2;            // 어미 시야: 물 영역 가로폭의 1.2배 (어항 전 범위)

    // ---- 속도 상수 (물 영역 가로폭 W 비율 / 초) ----
    var ADULT_BASE_FRAC = 0.088;     // 성체 기본 헤엄 (새끼 기본의 1.52배)
    var FRY_BASE_FRAC = 0.058;       // 새끼 기본 헤엄
    var ADULT_CHASE_MULT = 2.0;      // 성체 추격 (새끼 최고 속도의 약 2.0배)
    var FRY_FLEE_MULT = 1.5;         // 새끼 도주 (기본의 1.5배)
    var FRY_SEEK_MULT = 1.35;        // 새끼가 수초로 향할 때 (기본의 1.35배)
    var FRY_HIDDEN_MULT = 0.42;      // 수초 안 은신 중 천천히

    // ---- 새끼 행동 상수 ----
    var FRY_THREAT_FRAC = 0.26;      // 성체가 이 거리 안에 오면 놀라서 수초로 피신
    var FRY_LINGER_MIN = 5.0;        // 수초 안 은신 유지 (초)
    var FRY_LINGER_MAX = 13.0;
    var FRY_AWAY_MIN = 1.2;          // 잠깐 밖으로 나왔다 돌아오는 시간 (초)
    var FRY_AWAY_MAX = 3.0;

    // ---- 수초 배치 상수 ----
    var PLANT_BINS = 18;             // 가로를 18칸으로 나눠 한 바퀴씩 고르게 심음
    var PLANT_EDGE_L = 0.045;        // 심기 가능 구간 좌우 여백 (비율)
    var PLANT_EDGE_R = 0.045;
    var PLANT_DEPTH_BINS = 6;        // 자갈 뒷선~앞쪽 깊이를 6단계로 나눠 한 바퀴씩 고르게 심음
    // tank_rimless.webp(964x668) 실측 자갈 바닥: 뒷선 y≈457px(68.4%) ~ 앞쪽 표면 y≈574px(85.9%)
    // 뿌리 기준선을 자갈 뒷선~전면 유리 바로 안쪽(555px≈83.2%)까지 배치 (waterBox 높이 H 대비)
    var DEPTH_BACK_FRAC = 0.728;     // depth 0 (자갈 뒷선)
    var DEPTH_FRONT_FRAC = 0.955;    // depth 1 (자갈 앞쪽, 전면 유리 바로 안쪽)
    var PLANT_SCALE_BACK = 0.85;     // 뒤쪽 수초 크기
    var PLANT_SCALE_FRONT = 1.12;    // 앞쪽 수초 크기 (원근감)
    var PLANT_ROOT_DIP = 0.024;      // 뿌리 기준선 아래 자갈 속으로 묻히는 깊이 (H 대비)
    var PLANT_H_BASE = 0.717;        // v3 물 영역 높이(46.71%) → v4 확장 높이(65.14%) 환산 비율

    // ---- 깊이 정렬(z-index) ----
    var Z_BASE = 10;                 // 물고기·수초 z-index 시작값 (어항 사진 z-index 1 위)
    var Z_SPAN = 2000;               // Y가 클수록(앞쪽일수록) 커짐 (유리 5000 아래)

    // ---- 에셋 비율 (원본 이미지 가로 / 세로) ----
    var ADULT_SRC = './img/guppy/guppy_female_yellow.webp';
    var FRY_SRC = './img/guppy/guppy_fry.webp';
    var ADULT_ASPECT = 360 / 137;
    var FRY_ASPECT = 240 / 80;
    var PLANT_ASPECT = { 1: 150 / 420, 2: 213 / 420, 3: 252 / 420 };

    // ---- 물고기 크기 (물 영역 가로폭 W 대비) ----
    var ADULT_W_FRAC = 0.100;        // 820px 어항(물 영역 약 761px)에서 성체 약 76px
    var FRY_W_FRAC = 0.040;          // 새끼 약 30px
    var WATER_TOP_FRAC = 0.02;       // 물 수면 바로 아래
    var WATER_BOTTOM_FRAC = 0.985;   // 앞쪽 자갈 바로 위

    // ---- 기록 (전멸 시에만 표시) ----
    var RECORD_COLLECTION = 'guppy_records';
    var RECORD_STORAGE_KEY = 'guppy_records_v1';
    var RECORD_TOP_N = 10;
    var RECORD_NAME_MAX = 20;

    // ---- DOM ----
    var tankWrap = document.getElementById('tankWrap');
    var tank = document.getElementById('tank');
    var waterBox = document.getElementById('waterBox');
    var fishLayer = document.getElementById('fishLayer');
    var plantLayer = document.getElementById('plantLayer');
    var plantBtn = document.getElementById('plantBtn');
    var removePlantBtn = document.getElementById('removePlantBtn');
    var counterEl = document.getElementById('counter');
    var controlsEl = document.getElementById('controls');
    var extinctRow = document.getElementById('extinctRow');
    var floatPanel = document.getElementById('floatPanel');
    var recordTimeEl = document.getElementById('recordTime');
    var recordNameInput = document.getElementById('recordName');
    var recordSaveBtn = document.getElementById('recordSaveBtn');
    var recordHint = document.getElementById('recordHint');
    var recordBoard = document.getElementById('recordBoard');
    var recordListEl = document.getElementById('recordList');
    var resetBtn = document.getElementById('resetBtn');
    var introModal = document.getElementById('introModal');
    var introBtn = document.getElementById('introBtn');
    var warnModal = document.getElementById('warnModal');
    var warnBtn = document.getElementById('warnBtn');

    // ---- 상태 ----
    var state = 'intro';             // intro | running | warn | floated
    var W = 0, H = 0, waterTop = 0, waterBottom = 0;
    var adultW = 0, adultH = 0, fryW = 0, fryH = 0;
    var fishes = [];
    var plants = [];
    var adultCount = 0;
    var fryCount = 0;
    var warnedOxygen = false;        // 성체 80마리 경고를 이미 띄웠는지
    var rafId = 0;
    var lastFrame = 0;
    var plantBins = [];
    var plantDepthBins = [];

    // ---- 생존 시간 (시작 안내 [확인]부터, 경고 창 동안 정지, 전멸 순간 정지) ----
    var elapsedMs = 0;
    var segmentStart = 0;            // 현재 running 구간 시작 시각 (performance.now), 0이면 정지

    // ---- 기록 상태 ----
    var saving = false;
    var savedThisRound = false;
    var cloudAvailable = null;       // null=미확인, true=Firestore 사용 가능, false=localStorage 폴백
    var cloudRecords = [];
    var localRecords = [];
    var firestoreReady = null;

    // ---- 유틸 ----
    function rand(a, b) { return a + Math.random() * (b - a); }
    function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function normAngle(a) {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }
    function shuffle(arr) {
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        }
        return arr;
    }

    // ---- 크기 측정 (물 영역 기준) ----
    function measure() {
        var r = waterBox.getBoundingClientRect();
        W = r.width;
        H = r.height;
        waterTop = H * WATER_TOP_FRAC;
        waterBottom = H * WATER_BOTTOM_FRAC;
        adultW = Math.max(30, W * ADULT_W_FRAC);
        adultH = adultW / ADULT_ASPECT;
        fryW = Math.max(13, W * FRY_W_FRAC);
        fryH = fryW / FRY_ASPECT;
    }

    function updateCounter() {
        counterEl.textContent = '성체 ' + adultCount + ' · 새끼 ' + fryCount;
    }

    // ---- 생존 시간 ----
    function pauseTimer() {
        if (segmentStart > 0) {
            elapsedMs += Math.max(0, performance.now() - segmentStart);
            segmentStart = 0;
        }
    }

    function resumeTimer() {
        segmentStart = performance.now();
    }

    // n분 nn초 (60초 미만이면 0분 nn초, 초는 항상 두 자리)
    function formatElapsed(ms) {
        var total = Math.max(0, Math.floor(ms / 1000));
        var m = Math.floor(total / 60);
        var s = total % 60;
        return m + '분 ' + (s < 10 ? '0' + s : String(s)) + '초';
    }

    // 물 영역 로컬 Y(px) → 깊이 z-index (앞쪽 = Y 큼 = 위 레이어)
    function depthZ(y) {
        var fr = clamp(y / Math.max(1, H), 0, 1);
        return Z_BASE + Math.round(fr * Z_SPAN);
    }

    function placeFish(f) {
        var w = f.kind === 'adult' ? adultW : fryW;
        var h = f.kind === 'adult' ? adultH : fryH;
        f.el.style.transform = 'translate3d(' + (f.x - w / 2).toFixed(1) + 'px,' + (f.y - h / 2).toFixed(1) + 'px,0)';
        updateFishZ(f);
    }

    // 은신 중인 새끼는 해당 수초 바로 뒤 레이어(+반투명), 그 외에는 Y 깊이 순서
    function updateFishZ(f) {
        var z;
        if (f.kind === 'fry' && f.hidden) {
            var hp = f.plantRef || hiddenPlant(f);
            z = hp ? Math.max(2, hp.z - 1) : depthZ(f.y);
        } else {
            z = depthZ(f.y);
        }
        if (f.z !== z) {
            f.z = z;
            f.el.style.zIndex = String(z);
        }
    }

    // =========================
    //  구피 생성
    // =========================

    function createFish(kind, x, y) {
        var el = document.createElement('div');
        el.className = 'fish ' + kind;
        var w = kind === 'adult' ? adultW : fryW;
        el.style.width = w.toFixed(1) + 'px';

        var wig = document.createElement('div');
        wig.className = 'fish-wig';
        wig.style.animationDuration = rand(0.68, 1.15).toFixed(2) + 's';
        wig.style.animationDelay = (-rand(0, 1.2)).toFixed(2) + 's';

        var img = document.createElement('img');
        img.src = kind === 'adult' ? ADULT_SRC : FRY_SRC;
        img.alt = '';
        img.draggable = false;
        img.decoding = 'async';

        wig.appendChild(img);
        el.appendChild(wig);
        fishLayer.appendChild(el);

        var ang = rand(0, Math.PI * 2);
        var dir = Math.cos(ang) >= 0 ? 1 : -1;
        el.style.setProperty('--dir', String(dir));

        var f = {
            kind: kind,
            el: el,
            img: img,
            x: x,
            y: y,
            angle: ang,
            targetAngle: ang,
            turnTimer: rand(0.6, 2.4),
            spdMul: kind === 'adult' ? rand(0.95, 1.06) : rand(0.96, 1.05),
            dir: dir,
            age: 0,
            birthAcc: 0,
            prey: null,
            chaseTimer: 0,
            restMs: 0,
            retargetDelay: 0,
            graceMs: kind === 'fry' ? NEWBORN_GRACE_MS : 0,
            predator: null,
            hidden: false,
            mode: kind === 'fry' ? (plants.length ? 'seek' : 'free') : 'free',
            hideTimer: 0,
            awayTimer: 0,
            awayAngle: 0,
            plantTimer: 0,
            plantRef: null,
            homeX: 0,
            homeY: 0,
            z: 0,
            dead: false
        };
        placeFish(f);
        return f;
    }

    function spawnAdult(x, y) {
        var f = createFish('adult', clamp(x, adultW * 0.5, W - adultW * 0.5),
            clamp(y, waterTop + adultH * 0.5, waterBottom - adultH * 0.5));
        fishes.push(f);
        adultCount++;
        updateCounter();
        return f;
    }

    function spawnFry(x, y, newborn) {
        var f = createFish('fry', clamp(x, fryW * 0.5, W - fryW * 0.5),
            clamp(y, waterTop + fryH * 0.5, waterBottom - fryH * 0.5));
        if (newborn) {
            f.el.classList.add('newborn');
            setTimeout(function () { f.el.classList.remove('newborn'); }, 430);
        }
        fishes.push(f);
        fryCount++;
        updateCounter();
        return f;
    }

    // =========================
    //  수초
    // =========================

    // 가로를 PLANT_BINS 칸으로 나눈 섞인 순열에서 하나씩 뽑아
    // 연속 클릭에도 왼쪽·가운데·오른쪽이 고르게 채워지도록 함
    function nextPlantNx() {
        if (!plantBins.length) {
            plantBins = [];
            for (var i = 0; i < PLANT_BINS; i++) plantBins.push(i);
            shuffle(plantBins);
        }
        var bin = plantBins.pop();
        var span = 1 - PLANT_EDGE_L - PLANT_EDGE_R;
        var unit = (bin + 0.5 + rand(-0.32, 0.32)) / PLANT_BINS;
        return { v: clamp(PLANT_EDGE_L + unit * span, PLANT_EDGE_L, 1 - PLANT_EDGE_R), bin: bin };
    }

    // 깊이(depth): 0=자갈 뒷선 ~ 1=자갈 앞쪽. 6칸 섞은 순열에서 하나씩 뽑아 앞뒤로 고르게
    function nextPlantDepth() {
        if (!plantDepthBins.length) {
            plantDepthBins = [];
            for (var i = 0; i < PLANT_DEPTH_BINS; i++) plantDepthBins.push(i);
            shuffle(plantDepthBins);
        }
        var bin = plantDepthBins.pop();
        return { v: clamp((bin + 0.5 + rand(-0.35, 0.35)) / PLANT_DEPTH_BINS, 0, 1), bin: bin };
    }

    function layoutPlant(p) {
        var d = p.spec.depth;
        p.scale = PLANT_SCALE_BACK + (PLANT_SCALE_FRONT - PLANT_SCALE_BACK) * d;
        p.rootFrac = DEPTH_BACK_FRAC + (DEPTH_FRONT_FRAC - DEPTH_BACK_FRAC) * d;
        p.h = H * p.spec.hFrac * p.scale;
        p.w = p.h * PLANT_ASPECT[p.spec.type];
        p.x = p.spec.nx * W;
        p.rootY = H * p.rootFrac;                     // 뿌리가 자갈에 닿는 기준선 (px)
        p.bottom = H * (p.rootFrac + PLANT_ROOT_DIP); // 이미지 밑동(자갈 속에 묻히는 부분 포함)
        p.top = p.bottom - p.h;
        p.zoneHalf = Math.max(p.w * 0.48, 12);
        p.z = depthZ(p.rootY);

        var bury = H * PLANT_ROOT_DIP;

        // 위치·높이 모두 퍼센트 + translateX(-50%) 기준 → 컨테이너 폭/리사이즈와 무관
        p.el.style.height = (p.spec.hFrac * p.scale * 100).toFixed(2) + '%';
        p.el.style.left = (p.spec.nx * 100).toFixed(2) + '%';
        p.el.style.bottom = ((1 - p.rootFrac - PLANT_ROOT_DIP) * 100).toFixed(2) + '%';
        p.el.style.zIndex = String(p.z);
        p.el.style.setProperty('--bury', bury.toFixed(1) + 'px');
        p.el.style.setProperty('--bury-top', Math.max(bury, p.h * 0.17).toFixed(1) + 'px');
        p.el.style.setProperty('--bury-mid', Math.max(bury * 0.4, p.h * 0.06).toFixed(1) + 'px');
    }

    function addPlant() {
        if (state !== 'running' || plants.length >= MAX_PLANTS) return;

        var type = randInt(1, 3);
        var hFrac;
        if (type === 2) hFrac = rand(0.24, 0.36) * PLANT_H_BASE;
        else if (type === 1) hFrac = rand(0.20, 0.32) * PLANT_H_BASE;
        else hFrac = rand(0.17, 0.29) * PLANT_H_BASE;

        var nxSpec = nextPlantNx();
        var depthSpec = nextPlantDepth();
        var spec = {
            type: type,
            hFrac: hFrac,
            nx: nxSpec.v,
            nxBin: nxSpec.bin,
            depth: depthSpec.v,
            depthBin: depthSpec.bin,
            tilt: rand(-4, 4)
        };

        var el = document.createElement('div');
        el.className = 'plant';
        var img = document.createElement('img');
        img.src = './img/guppy/plant_' + type + '.webp';
        img.alt = '';
        img.draggable = false;
        el.appendChild(img);
        plantLayer.appendChild(el);

        var p = {
            el: el, spec: spec, x: 0, w: 0, h: 0, top: 0, bottom: 0, rootY: 0, rootFrac: 0, scale: 1, z: 0, zoneHalf: 0
        };
        el.style.setProperty('--tilt', spec.tilt.toFixed(1) + 'deg');
        layoutPlant(p);

        el.classList.add('dropping');
        setTimeout(function () { el.classList.remove('dropping'); }, 520);

        plants.push(p);
        syncControls();
    }

    // 수초 1개 제거: 가장 최근에 심은 수초를 뽑고, 그 수초의 가로빈·깊이빈을 풀로 돌려줌
    function removePlant() {
        if (state !== 'running' || !plants.length) return;
        var p = plants.pop();

        // 18칸/6칸 배치 풀을 초기화하지 않고, 비워진 빈만 그대로 되돌려 다음 수초가 그 자리를 채우게 함
        // (풀에 이미 들어 있는 빈이면 중복으로 넣지 않음)
        if (plantBins.indexOf(p.spec.nxBin) === -1) plantBins.push(p.spec.nxBin);
        if (plantDepthBins.indexOf(p.spec.depthBin) === -1) plantDepthBins.push(p.spec.depthBin);

        p.el.classList.add('removing');
        setTimeout(function () { p.el.remove(); }, 180);

        refreshHiddenStates();
        syncControls();
    }

    // 수초가 사라진 뒤 은신 상태를 즉시 다시 계산 (숨어 있던 새끼는 노출 상태로)
    function refreshHiddenStates() {
        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            if (f.dead) continue;
            if (f.kind === 'fry') {
                if (f.plantRef && plants.indexOf(f.plantRef) === -1) f.plantRef = null;
                var hid = isHidden(f);
                if (hid !== f.hidden) {
                    f.hidden = hid;
                    f.el.classList.toggle('hidden', hid);
                }
                if (f.mode === 'hide' && !f.hidden) {
                    f.mode = plants.length ? 'seek' : 'free';
                    f.plantRef = null;
                    f.plantTimer = 0;
                }
            } else if (f.prey && f.prey.dead) {
                f.prey = null;
            }
        }
    }

    // 버튼 상태(수초 가득 참 · 수초 0개 · 일시정지/전멸)를 한곳에서 관리
    function syncControls() {
        var running = state === 'running';
        var full = plants.length >= MAX_PLANTS;
        plantBtn.disabled = !running || full;
        plantBtn.title = (running && full) ? '수초가 가득 찼어요' : '';
        removePlantBtn.disabled = !running || plants.length === 0;
    }

    // 수초 은신 판정: 확장된 Y 좌표계에서 수초의 실제 위치·높이(top~뿌리 기준선) 기준
    function hiddenPlant(f) {
        for (var i = 0; i < plants.length; i++) {
            var p = plants[i];
            if (Math.abs(f.x - p.x) <= p.zoneHalf && f.y >= p.top && f.y <= p.rootY) return p;
        }
        return null;
    }

    function isHidden(f) {
        return hiddenPlant(f) !== null;
    }

    function hidePoint(p) {
        return {
            x: p.x,
            y: clamp(p.top + (p.rootY - p.top) * 0.45, waterTop + fryH, waterBottom - fryH)
        };
    }

    function nearestPlant(f) {
        var best = null;
        var bd = Infinity;
        for (var i = 0; i < plants.length; i++) {
            var p = plants[i];
            var hp = hidePoint(p);
            var dx = hp.x - f.x;
            var dy = hp.y - f.y;
            var d2 = dx * dx + dy * dy;
            if (d2 < bd) {
                bd = d2;
                best = p;
            }
        }
        return best;
    }

    function fryThreat(f) {
        var range = W * FRY_THREAT_FRAC;
        var r2 = range * range;
        var best = null;
        var bd = r2;
        for (var i = 0; i < fishes.length; i++) {
            var a = fishes[i];
            if (a.kind !== 'adult' || a.dead) continue;
            var dx = a.x - f.x;
            var dy = a.y - f.y;
            var d2 = dx * dx + dy * dy;
            if (d2 < bd) {
                bd = d2;
                best = a;
            }
        }
        return best;
    }

    // =========================
    //  출산 · 성장 · 포식
    // =========================

    function giveBirth(adult) {
        if (state !== 'running') return;
        dropPrey(adult);
        adult.restMs = POST_BIRTH_REST_MS;
        var n = randInt(BIRTH_MIN, BIRTH_MAX);
        for (var i = 0; i < n; i++) {
            var bx = adult.x - Math.cos(adult.angle) * adultW * 0.24 + rand(-5, 5);
            var by = adult.y + adultH * 0.38 + rand(-4, 6);
            spawnFry(bx, by, true);
        }
    }

    function growUp(f) {
        if (f.kind !== 'fry' || f.dead) return;
        if (f.predator && f.predator.prey === f) f.predator.prey = null;
        f.predator = null;
        f.kind = 'adult';
        f.mode = 'free';
        f.hidden = false;
        f.plantRef = null;
        f.el.classList.remove('fry', 'hidden');
        f.el.classList.add('adult');
        f.el.style.width = adultW.toFixed(1) + 'px';
        f.img.src = ADULT_SRC;
        f.age = 0;
        f.birthAcc = 0;
        f.spdMul = rand(0.95, 1.06);
        f.prey = null;
        f.restMs = 0;
        f.retargetDelay = 0;
        fryCount--;
        adultCount++;
        updateCounter();
        placeFish(f);

        if (state === 'running') {
            if (adultCount < ADULT_WARN) warnedOxygen = false;
            if (adultCount >= ADULT_FLOAT) enterFloat();
            else if (adultCount >= ADULT_WARN && !warnedOxygen) showWarnOxygen();
        }
    }

    function eat(adult, fry) {
        if (fry.dead) return;
        fry.dead = true;
        fry.predator = null;
        fry.el.classList.add('eaten');
        fryCount--;
        updateCounter();
        var el = fry.el;
        setTimeout(function () { el.remove(); }, 190);
    }

    function dropPrey(adult) {
        if (adult.prey && adult.prey.predator === adult) adult.prey.predator = null;
        adult.prey = null;
        adult.chaseTimer = 0;
    }

    function updatePredation(adult, dt) {
        var dtMs = dt * 1000;

        if (adult.prey && (adult.prey.dead || adult.prey.hidden)) {
            var escaped = adult.prey.hidden;
            dropPrey(adult);
            adult.retargetDelay = escaped ? rand(ESCAPE_COOLDOWN_MIN, ESCAPE_COOLDOWN_MAX) : 0;
        }

        if (adult.prey) {
            adult.chaseTimer -= dt;
            if (adult.chaseTimer <= 0) {
                dropPrey(adult);
                adult.retargetDelay = rand(0.25, 0.45);
            } else {
                var p = adult.prey;
                var dx = p.x - adult.x;
                var dy = p.y - adult.y;
                var d = Math.sqrt(dx * dx + dy * dy);
                if (d < adultW * 0.30) {
                    eat(adult, p);
                    adult.prey = null;
                    adult.chaseTimer = 0;
                    adult.retargetDelay = rand(EAT_COOLDOWN_MIN, EAT_COOLDOWN_MAX);
                }
            }
            return;
        }

        if (adult.restMs > 0) {
            adult.restMs -= dtMs;
            if (adult.restMs > 0) return;
            adult.restMs = 0;
        }

        if (adult.retargetDelay > 0) {
            adult.retargetDelay -= dt;
            if (adult.retargetDelay > 0) return;
            adult.retargetDelay = 0;
        }

        // 어항 전 범위에서 수초 밖(노출된) 새끼 중 가장 가까운 한 마리를 노림
        var sight = W * SIGHT_FRAC;
        var bd = sight * sight;
        var best = null;
        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            if (f.kind !== 'fry' || f.hidden || f.dead || f.graceMs > 0) continue;
            var fx = f.x - adult.x;
            var fy = f.y - adult.y;
            var d2 = fx * fx + fy * fy;
            if (d2 < bd) {
                bd = d2;
                best = f;
            }
        }
        if (best) {
            adult.prey = best;
            best.predator = adult;
            adult.chaseTimer = CHASE_LIMIT_S;
        }
    }

    // =========================
    //  헤엄 물리
    // =========================

    function wanderBoundary(f, w, h, x0, x1, y0, y1) {
        var lookX = w * 1.25;
        var lookY = h * 2.0;
        var a = f.targetAngle;
        if (f.x - x0 < lookX && Math.cos(a) < -0.15) {
            f.targetAngle = Math.atan2(Math.sin(a), -Math.cos(a));
        } else if (x1 - f.x < lookX && Math.cos(a) > 0.15) {
            f.targetAngle = Math.atan2(Math.sin(a), -Math.cos(a));
        }
        a = f.targetAngle;
        if (f.y - y0 < lookY && Math.sin(a) < -0.15) {
            f.targetAngle = Math.atan2(-Math.sin(a), Math.cos(a));
        } else if (y1 - f.y < lookY && Math.sin(a) > 0.15) {
            f.targetAngle = Math.atan2(-Math.sin(a), Math.cos(a));
        }
    }

    function wanderSteer(f, dt, w, h, x0, x1, y0, y1) {
        f.turnTimer -= dt;
        if (f.turnTimer <= 0) {
            f.targetAngle = f.angle + rand(-1.1, 1.1);
            if (Math.random() < 0.3) f.targetAngle = rand(0, Math.PI * 2);
            f.turnTimer = rand(0.9, 2.8);
        }
        wanderBoundary(f, w, h, x0, x1, y0, y1);
    }

    function steerAndMove(f, dt) {
        var isAdult = f.kind === 'adult';
        var w = isAdult ? adultW : fryW;
        var h = isAdult ? adultH : fryH;
        var padX = Math.max(6, w * 0.40);
        var padY = Math.max(4, h * 0.52);
        var x0 = padX, x1 = W - padX;
        var y0 = waterTop + padY, y1 = waterBottom - padY;

        // 숨김 상태 갱신 (수초 영역 안이면 숨음)
        var hid = isHidden(f);
        if (hid !== f.hidden) {
            f.hidden = hid;
            f.el.classList.toggle('hidden', hid);
        }

        var mult = 1;
        var maxTurn = 2.3;

        if (isAdult) {
            if (f.prey && !f.prey.dead) {
                f.targetAngle = Math.atan2(f.prey.y - f.y, f.prey.x - f.x);
                mult = ADULT_CHASE_MULT;
                maxTurn = 4.6;
            } else {
                wanderSteer(f, dt, w, h, x0, x1, y0, y1);
            }
        } else {
            var threat = fryThreat(f);
            var targeted = !!(f.predator && !f.predator.dead && f.predator.prey === f);
            var scared = targeted || !!threat;
            var plant = plants.length ? nearestPlant(f) : null;

            if (f.mode !== 'hide' && !plant) f.mode = 'free';
            if (f.mode === 'free' && plant) f.mode = 'seek';
            if (f.mode === 'hide' && !f.hidden) f.mode = 'seek';

            if (f.mode === 'hide' && plant) {
                var home = f.plantRef || plant;
                f.hideTimer -= dt;
                if (scared) f.hideTimer = Math.max(f.hideTimer, 1.6);

                if (f.hideTimer <= 0) {
                    // 잠깐 수초 밖으로 나와 헤엄
                    var hp0 = hidePoint(home);
                    var ax = f.x - hp0.x;
                    var ay = f.y - hp0.y;
                    f.awayAngle = (Math.abs(ax) + Math.abs(ay) > 4) ? Math.atan2(ay, ax) : rand(0, Math.PI * 2);
                    f.awayTimer = rand(FRY_AWAY_MIN, FRY_AWAY_MAX);
                    f.turnTimer = rand(0.5, 1.2);
                    f.mode = 'away';
                } else {
                    // 수초 안에서 천천히 은신
                    f.plantTimer -= dt;
                    if (f.plantTimer <= 0) {
                        f.homeX = home.x + rand(-0.5, 0.5) * home.zoneHalf;
                        f.homeY = clamp(home.top + rand(0.25, 0.85) * (home.rootY - home.top), y0, y1);
                        f.plantTimer = rand(0.5, 1.4);
                    }
                    f.targetAngle = Math.atan2(f.homeY - f.y, f.homeX - f.x);
                    mult = FRY_HIDDEN_MULT;
                    maxTurn = 3.2;
                }
            } else if (f.mode === 'away') {
                if (f.hidden) {
                    f.mode = 'hide';
                    f.hideTimer = rand(FRY_LINGER_MIN, FRY_LINGER_MAX);
                    f.plantRef = plant;
                    f.plantTimer = 0;
                } else if (scared && plant) {
                    f.mode = 'seek';
                } else {
                    f.awayTimer -= dt;
                    f.turnTimer -= dt;
                    if (f.turnTimer <= 0) {
                        f.awayAngle += rand(-0.8, 0.8);
                        f.turnTimer = rand(0.5, 1.2);
                    }
                    f.targetAngle = f.awayAngle;
                    if (f.awayTimer <= 0) f.mode = plant ? 'seek' : 'free';
                    mult = 1.0;
                    wanderBoundary(f, w, h, x0, x1, y0, y1);
                }
            }

            if (f.mode === 'seek' && plant) {
                var hp = hidePoint(plant);
                f.targetAngle = Math.atan2(hp.y - f.y, hp.x - f.x);
                mult = scared ? FRY_FLEE_MULT : FRY_SEEK_MULT;
                maxTurn = scared ? 4.0 : 3.0;
            } else if (f.mode === 'free' || (f.mode === 'away' && !scared)) {
                if (f.mode === 'free') {
                    if (scared) {
                        var src = threat || f.predator;
                        if (src) {
                            var dxa = f.x - src.x;
                            var dya = f.y - src.y;
                            if (dxa === 0 && dya === 0) dxa = rand(-1, 1);
                            f.targetAngle = Math.atan2(dya, dxa);
                        }
                        mult = FRY_FLEE_MULT;
                        maxTurn = 4.0;
                    } else {
                        wanderSteer(f, dt, w, h, x0, x1, y0, y1);
                    }
                }
            }

            // 수초에 닿으면 은신 모드로
            if (f.mode === 'seek' && f.hidden && plant) {
                f.mode = 'hide';
                f.hideTimer = rand(FRY_LINGER_MIN, FRY_LINGER_MAX);
                f.plantRef = plant;
                f.plantTimer = 0;
            }
        }

        var diff = normAngle(f.targetAngle - f.angle);
        var maxTurnRad = maxTurn * dt;
        f.angle = normAngle(f.angle + clamp(diff, -maxTurnRad, maxTurnRad));

        var base = isAdult ? ADULT_BASE_FRAC * W * f.spdMul : FRY_BASE_FRAC * W * f.spdMul;
        var sp = base * mult;

        f.x += Math.cos(f.angle) * sp * dt;
        f.y += Math.sin(f.angle) * sp * dt;

        // 벽에 닿으면 부드럽게 회전
        if (f.x < x0) {
            f.x = x0;
            f.angle = normAngle(Math.PI - f.angle);
            f.targetAngle = f.angle + rand(-0.4, 0.4);
        } else if (f.x > x1) {
            f.x = x1;
            f.angle = normAngle(Math.PI - f.angle);
            f.targetAngle = f.angle + rand(-0.4, 0.4);
        }
        if (f.y < y0) {
            f.y = y0;
            f.angle = normAngle(-f.angle);
            f.targetAngle = f.angle + rand(-0.4, 0.4);
        } else if (f.y > y1) {
            f.y = y1;
            f.angle = normAngle(-f.angle);
            f.targetAngle = f.angle + rand(-0.4, 0.4);
        }

        f.el.style.transform = 'translate3d(' + (f.x - w / 2).toFixed(1) + 'px,' + (f.y - h / 2).toFixed(1) + 'px,0)';
        updateFishZ(f);
        var dir = Math.cos(f.angle) >= 0 ? 1 : -1;
        if (dir !== f.dir) {
            f.dir = dir;
            f.el.style.setProperty('--dir', String(dir));
        }
    }

    // =========================
    //  메인 루프
    // =========================

    function update(dt) {
        var dtMs = dt * 1000;

        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            if (f.dead) continue;
            if (f.kind === 'fry') {
                f.age += dtMs;
                if (f.graceMs > 0) f.graceMs -= dtMs;
                if (f.age >= GROW_MS) {
                    growUp(f);
                    if (state !== 'running') return;   // 성체 150 경고 / 200 전멸 부유로 정지
                }
            }
        }

        for (var j = 0; j < fishes.length; j++) {
            var g = fishes[j];
            if (g.dead) continue;

            if (g.kind === 'adult') {
                g.birthAcc += dtMs;
                if (g.birthAcc >= BIRTH_INTERVAL_MS) {
                    g.birthAcc -= BIRTH_INTERVAL_MS;
                    giveBirth(g);
                    if (state !== 'running') break;
                }
                updatePredation(g, dt);
            }
            steerAndMove(g, dt);
        }

        var anyDead = false;
        for (var k = 0; k < fishes.length; k++) {
            if (fishes[k].dead) { anyDead = true; break; }
        }
        if (anyDead) {
            fishes = fishes.filter(function (x) { return !x.dead; });
        }
    }

    function frame(now) {
        rafId = 0;
        if (state !== 'running') return;
        var dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
        lastFrame = now;
        update(dt);
        if (state === 'running') rafId = requestAnimationFrame(frame);
    }

    // =========================
    //  과밀 경고 (성체 80) · 전멸 부유 (성체 120)
    // =========================

    function showWarnOxygen() {
        if (state !== 'running' || warnedOxygen) return;
        warnedOxygen = true;
        pauseTimer();                // 경고 창이 떠 있는 동안 생존 시간 정지
        state = 'warn';
        warnModal.hidden = false;
        syncControls();
    }

    function resumeFromWarn() {
        if (state !== 'warn') return;
        warnModal.hidden = true;
        state = 'running';
        lastFrame = performance.now();
        resumeTimer();               // 확인 후 이어서 누적
        syncControls();
        rafId = requestAnimationFrame(frame);
    }

    // 부유 시 수면 바로 아래 기준 Y (물 영역 로컬 px)
    function surfaceFloatY(f) {
        var h = f.kind === 'adult' ? adultH : fryH;
        var band = f.kind === 'adult' ? H * 0.055 : H * 0.035;
        return waterTop + h * 0.55 + (f.floatBand || 0) * band;
    }

    function enterFloat() {
        if (state !== 'running' && state !== 'warn') return;
        pauseTimer();                // 전멸 순간 정확히 멈춤
        state = 'floated';
        warnModal.hidden = true;

        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            if (f.dead) continue;
            f.prey = null;
            f.predator = null;
            f.restMs = 0;
            f.hidden = false;
            f.plantRef = null;
            f.el.classList.remove('hidden');
            f.el.classList.add('floated');
            f.floatBand = Math.random();
            f.floatStartY = f.y;
            f.floatBaseY = surfaceFloatY(f);
            f.floatT = rand(0, 10);
            f.floatTilt = rand(-16, 16);
            f.floatPhase = rand(0, Math.PI * 2);
            f.floatSpeed = rand(0.9, 1.9);
            f.floatAmp = rand(1.6, 4.2);
            f.floatDrift = rand(-0.007, 0.007) * W;
            f.floatRise = 0;
            f.floatRiseDur = rand(FLOAT_RISE_MIN, FLOAT_RISE_MAX);
        }

        controlsEl.hidden = true;
        extinctRow.hidden = false;
        recordBoard.hidden = false;
        onExtinction();
        lastFrame = performance.now();
        rafId = requestAnimationFrame(floatFrame);
    }

    // 전멸 부유 틱: 뒤집힌 구피들이 수면 근처에서 살짝 위아래로 흔들리며 미세하게 표류
    function updateFloats(dt) {
        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            if (f.dead) continue;
            var isAdult = f.kind === 'adult';
            var w = isAdult ? adultW : fryW;
            var h = isAdult ? adultH : fryH;
            var padX = Math.max(6, w * 0.4);

            f.floatT += dt;
            f.x += f.floatDrift * dt;
            if (f.x < padX) {
                f.x = padX;
                f.floatDrift = Math.abs(f.floatDrift);
            } else if (f.x > W - padX) {
                f.x = W - padX;
                f.floatDrift = -Math.abs(f.floatDrift);
            }

            if (f.floatRise < 1) f.floatRise = Math.min(1, f.floatRise + dt / f.floatRiseDur);
            var ease = 1 - Math.pow(1 - f.floatRise, 3);
            var bob = Math.sin(f.floatT * f.floatSpeed + f.floatPhase) * f.floatAmp;
            var y = f.floatStartY + (f.floatBaseY - f.floatStartY) * ease + bob * ease;
            var tilt = f.floatTilt + Math.sin(f.floatT * 0.7 + f.floatPhase) * 1.6;

            f.el.style.transform = 'translate3d(' + (f.x - w / 2).toFixed(1) + 'px,' + (y - h / 2).toFixed(1) + 'px,0) rotate(' + tilt.toFixed(1) + 'deg) scaleY(-1)';

            var z = depthZ(y);
            if (z !== f.z) {
                f.z = z;
                f.el.style.zIndex = String(z);
            }
        }
    }

    function floatFrame(now) {
        rafId = 0;
        if (state !== 'floated') return;
        var dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
        lastFrame = now;
        updateFloats(dt);
        if (state === 'floated') rafId = requestAnimationFrame(floatFrame);
    }

    // =========================
    //  전멸 기록 (전멸 시에만 표시 · Firestore 우선, localStorage 폴백)
    // =========================

    function resetRecordForm() {
        saving = false;
        savedThisRound = false;
        recordNameInput.value = '';
        recordNameInput.disabled = false;
        recordSaveBtn.disabled = false;
        recordSaveBtn.textContent = '저장';
        recordHint.hidden = true;
    }

    function onExtinction() {
        recordTimeEl.textContent = '당신의 기록: ' + formatElapsed(elapsedMs);
        resetRecordForm();
        loadRecords();
    }

    function loadLocalRecords() {
        try {
            var raw = localStorage.getItem(RECORD_STORAGE_KEY);
            var arr = raw ? JSON.parse(raw) : [];
            if (!Array.isArray(arr)) arr = [];
            localRecords = [];
            for (var i = 0; i < arr.length; i++) {
                var r = arr[i];
                if (!r || typeof r.name !== 'string' || typeof r.elapsedMs !== 'number' || !isFinite(r.elapsedMs)) continue;
                localRecords.push({
                    name: r.name.slice(0, RECORD_NAME_MAX),
                    elapsedMs: Math.max(0, r.elapsedMs),
                    createdAt: typeof r.createdAt === 'number' ? r.createdAt : null
                });
            }
        } catch (e) {
            localRecords = [];
        }
    }

    function saveLocalRecords() {
        try {
            localStorage.setItem(RECORD_STORAGE_KEY, JSON.stringify(localRecords.slice(0, 50)));
        } catch (e) {
            // 저장소를 쓸 수 없으면 조용히 무시
        }
    }

    function getFirestoreApi() {
        if (!firestoreReady) {
            firestoreReady = Promise.all([
                import('./firebase.js'),
                import('https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js')
            ]).then(function (mods) {
                return { db: mods[0].db, fs: mods[1] };
            }).catch(function () {
                return null;
            });
        }
        return firestoreReady;
    }

    function fetchCloudRecords() {
        return getFirestoreApi().then(function (api) {
            if (!api) throw new Error('firebase unavailable');
            var fs = api.fs;
            var q = fs.query(
                fs.collection(api.db, RECORD_COLLECTION),
                fs.orderBy('elapsedMs', 'desc'),
                fs.limit(RECORD_TOP_N)
            );
            return fs.getDocs(q);
        }).then(function (snap) {
            var out = [];
            snap.forEach(function (doc) {
                var d = doc.data() || {};
                if (typeof d.elapsedMs !== 'number' || !isFinite(d.elapsedMs)) return;
                out.push({
                    name: typeof d.name === 'string' ? d.name.slice(0, RECORD_NAME_MAX) : '',
                    elapsedMs: Math.max(0, d.elapsedMs),
                    createdAt: null
                });
            });
            return out;
        });
    }

    function renderRecords() {
        var all = cloudRecords.concat(localRecords);
        all.sort(function (a, b) { return b.elapsedMs - a.elapsedMs; });
        var top = all.slice(0, RECORD_TOP_N);

        recordListEl.innerHTML = '';

        if (!top.length) {
            var empty = document.createElement('li');
            empty.className = 'record-empty';
            empty.textContent = '아직 기록이 없습니다.';
            recordListEl.appendChild(empty);
            return;
        }

        for (var i = 0; i < top.length; i++) {
            var r = top[i];
            var li = document.createElement('li');

            var rank = document.createElement('span');
            rank.className = 'record-rank';
            rank.textContent = String(i + 1);

            var name = document.createElement('span');
            name.className = 'record-name';
            name.textContent = r.name || '이름 없음';

            var time = document.createElement('span');
            time.className = 'record-time-val';
            time.textContent = formatElapsed(r.elapsedMs);

            li.appendChild(rank);
            li.appendChild(name);
            li.appendChild(time);
            recordListEl.appendChild(li);
        }
    }

    function loadRecords() {
        loadLocalRecords();
        renderRecords();

        if (cloudAvailable === false) return;

        fetchCloudRecords().then(function (list) {
            cloudAvailable = true;
            cloudRecords = list;
            renderRecords();
        }).catch(function () {
            // 권한/규칙/네트워크 문제로 읽기 거부 → 조용히 localStorage 폴백
            cloudAvailable = false;
            cloudRecords = [];
            renderRecords();
        });
    }

    function saveRecord() {
        if (saving || savedThisRound || state !== 'floated') return;

        var name = recordNameInput.value.trim().slice(0, RECORD_NAME_MAX);
        if (!name) {
            recordHint.hidden = false;
            recordNameInput.focus();
            return;
        }

        recordHint.hidden = true;
        saving = true;
        recordSaveBtn.disabled = true;
        recordSaveBtn.textContent = '저장 중…';
        recordNameInput.disabled = true;

        var rec = { name: name, elapsedMs: Math.round(elapsedMs), createdAt: Date.now() };

        function finish() {
            saving = false;
            savedThisRound = true;
            recordSaveBtn.textContent = '저장됨';
            recordSaveBtn.disabled = true;
            renderRecords();
        }

        function finishLocal() {
            cloudAvailable = false;          // 이후 이 세션에서는 Firestore 재시도 없이 로컬로만
            localRecords.push({ name: rec.name, elapsedMs: rec.elapsedMs, createdAt: rec.createdAt });
            localRecords.sort(function (a, b) { return b.elapsedMs - a.elapsedMs; });
            if (localRecords.length > 50) localRecords = localRecords.slice(0, 50);
            saveLocalRecords();
            finish();
        }

        if (cloudAvailable === false) {
            finishLocal();
            return;
        }

        getFirestoreApi().then(function (api) {
            if (!api) throw new Error('firebase unavailable');
            var fs = api.fs;
            return fs.addDoc(fs.collection(api.db, RECORD_COLLECTION), {
                name: rec.name,
                elapsedMs: rec.elapsedMs,
                createdAt: fs.serverTimestamp()
            });
        }).then(function () {
            cloudAvailable = true;
            return fetchCloudRecords().then(function (list) {
                cloudRecords = list;
                finish();
            }).catch(function () {
                cloudRecords.push(rec);
                finish();
            });
        }).catch(function () {
            // 쓰기 거부 → 조용히 localStorage 폴백
            finishLocal();
        });
    }

    // =========================
    //  새 어항 / 리셋 / 시작
    // =========================

    function clearTankContents() {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }

        extinctRow.hidden = true;
        recordBoard.hidden = true;
        warnModal.hidden = true;
        controlsEl.hidden = false;

        for (var i = 0; i < fishes.length; i++) fishes[i].el.remove();
        fishes = [];
        plants = [];
        plantLayer.innerHTML = '';
        adultCount = 0;
        fryCount = 0;
        warnedOxygen = false;
        plantBins = [];
        plantDepthBins = [];

        // 생존 시간·기록 폼·기록 목록 초기화
        elapsedMs = 0;
        segmentStart = 0;
        recordTimeEl.textContent = '당신의 기록: ' + formatElapsed(0);
        resetRecordForm();
        recordListEl.innerHTML = '';
        cloudRecords = [];
    }

    function setupTank() {
        measure();
        // 성체 노란 암컷 구피 1마리로 시작
        spawnAdult(W * 0.42, waterTop + (waterBottom - waterTop) * 0.46);
        updateCounter();
    }

    function startRunning() {
        state = 'running';
        elapsedMs = 0;
        resumeTimer();
        lastFrame = performance.now();
        syncControls();
        rafId = requestAnimationFrame(frame);
    }

    function resetTank() {
        clearTankContents();
        setupTank();
        startRunning();
    }

    function bootIntro() {
        clearTankContents();
        setupTank();
        state = 'intro';
        introModal.hidden = false;
        syncControls();
    }

    // =========================
    //  리사이즈
    // =========================

    function onResize() {
        var oldW = W, oldH = H, oldWT = waterTop, oldWB = waterBottom;
        measure();
        if (!oldW || !oldH) return;

        if (state === 'floated') {
            var rw = W / oldW;
            var rh = H / oldH;
            for (var a = 0; a < fishes.length; a++) {
                var fa = fishes[a];
                fa.el.style.width = (fa.kind === 'adult' ? adultW : fryW).toFixed(1) + 'px';
                fa.x = clamp(fa.x * rw, 0, W);
                fa.floatBaseY = surfaceFloatY(fa);
                fa.floatStartY = fa.floatStartY * rh;
            }
            for (var b = 0; b < plants.length; b++) layoutPlant(plants[b]);
            return;
        }

        var rx = W / oldW;
        var ry = (waterBottom - waterTop) / Math.max(1, oldWB - oldWT);

        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            f.x = clamp(f.x * rx, fryW * 0.5, W - fryW * 0.5);
            f.y = clamp(waterTop + (f.y - oldWT) * ry, waterTop + fryH * 0.5, waterBottom - fryH * 0.5);
            f.el.style.width = (f.kind === 'adult' ? adultW : fryW).toFixed(1) + 'px';
            placeFish(f);
        }
        for (var j = 0; j < plants.length; j++) layoutPlant(plants[j]);
    }

    // =========================
    //  시작
    // =========================

    plantBtn.addEventListener('click', addPlant);
    removePlantBtn.addEventListener('click', removePlant);
    resetBtn.addEventListener('click', function () {
        if (state === 'floated') resetTank();
    });
    introBtn.addEventListener('click', function () {
        if (state !== 'intro') return;
        introModal.hidden = true;
        startRunning();
    });
    warnBtn.addEventListener('click', resumeFromWarn);
    recordSaveBtn.addEventListener('click', saveRecord);
    recordNameInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            saveRecord();
        }
    });
    recordNameInput.addEventListener('input', function () {
        recordHint.hidden = true;
    });
    window.addEventListener('resize', onResize);

    bootIntro();

})();
