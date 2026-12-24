/* =========================
   구피 어항 게임 (guppy.js)
   - 방문자마다 새 어항 (완전 클라이언트 로컬)
   - 성체 노란 암컷 구피 1마리로 시작
   - 10초마다 출산 / 60초면 새끼가 성체로 성장 / 80마리에서 어항 붕괴
========================= */

(function () {
    'use strict';

    // ---- 게임 규칙 ----
    var BIRTH_INTERVAL_MS = 10000;   // 성체 암컷 1마리당 출산 간격
    var GROW_MS = 60000;             // 새끼가 성체로 자라는 시간
    var MAX_FISH = 80;               // 어항 붕괴 기준 마릿수
    var MAX_PLANTS = 30;             // 심을 수 있는 수초 최대 개수
    var BIRTH_MIN = 1;               // 한 번에 낳는 새끼 수 (최소)
    var BIRTH_MAX = 2;               // 한 번에 낳는 새끼 수 (최대)
    var SHAKE_MS = 1100;             // 붕괴 전 덜덜 떨림
    var CRACK_MS = 900;              // 금 가는 시간
    var NEWBORN_GRACE_MS = 2500;     // 갓 태어난 새끼가 잡아먹히지 않는 유예 시간
    var SIGHT_FRAC = 0.13;           // 어항 너비 대비 성체가 새끼를 발견하는 거리

    // ---- 에셋 비율 (원본 이미지 가로 / 세로) ----
    var ADULT_SRC = './img/guppy/guppy_female_yellow.webp';
    var FRY_SRC = './img/guppy/guppy_fry.webp';
    var ADULT_ASPECT = 360 / 137;
    var FRY_ASPECT = 240 / 80;
    var PLANT_ASPECT = { 1: 150 / 420, 2: 213 / 420, 3: 252 / 420 };
    var GRAVEL_FRAC = 0.12;          // 어항 높이 대비 자갈 높이
    var WATER_TOP_FRAC = 0.075;      // 물 수면 위치

    // ---- DOM ----
    var tankWrap = document.getElementById('tankWrap');
    var tank = document.getElementById('tank');
    var fishLayer = document.getElementById('fishLayer');
    var plantLayer = document.getElementById('plantLayer');
    var cracksSvg = document.getElementById('cracks');
    var plantBtn = document.getElementById('plantBtn');
    var counterEl = document.getElementById('counter');
    var controlsEl = document.getElementById('controls');
    var collapsePanel = document.getElementById('collapsePanel');
    var resetBtn = document.getElementById('resetBtn');
    var fallLayer = document.getElementById('fallLayer');

    // ---- 상태 ----
    var state = 'idle';              // idle | running | collapsing | collapsed
    var W = 0, H = 0, gravelH = 0, waterTop = 0, waterBottom = 0;
    var adultW = 0, adultH = 0, fryW = 0, fryH = 0;
    var fishes = [];
    var plants = [];
    var adultCount = 0;
    var fryCount = 0;
    var rafId = 0;
    var lastFrame = 0;

    // ---- 유틸 ----
    function rand(a, b) { return a + Math.random() * (b - a); }
    function randInt(a, b) { return Math.floor(rand(a, b + 1)); }
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function normAngle(a) {
        while (a > Math.PI) a -= Math.PI * 2;
        while (a < -Math.PI) a += Math.PI * 2;
        return a;
    }

    // ---- 크기 측정 ----
    function measure() {
        var r = tank.getBoundingClientRect();
        W = r.width;
        H = r.height;
        gravelH = H * GRAVEL_FRAC;
        waterTop = H * WATER_TOP_FRAC;
        waterBottom = H - gravelH - 2;
        adultW = Math.max(26, W * 0.066);
        adultH = adultW / ADULT_ASPECT;
        fryW = Math.max(13, W * 0.030);
        fryH = fryW / FRY_ASPECT;
    }

    function speedScale() {
        return clamp(W / 820, 0.42, 1.15);
    }

    function updateCounter() {
        counterEl.textContent = '성체 ' + adultCount + ' · 새끼 ' + fryCount + ' / ' + MAX_FISH;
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
        var sp = speedScale();
        var f = {
            kind: kind,
            el: el,
            img: img,
            x: x,
            y: y,
            angle: ang,
            targetAngle: ang,
            turnTimer: rand(0.6, 2.4),
            speed: kind === 'adult' ? rand(26, 40) * sp : rand(17, 27) * sp,
            dir: 0,
            age: 0,
            birthAcc: 0,
            prey: null,
            chaseTimer: 0,
            chaseCooldown: 0,
            graceMs: kind === 'fry' ? NEWBORN_GRACE_MS : 0,
            predator: null,
            hidden: false,
            dead: false
        };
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

    function totalFish() {
        return adultCount + fryCount;
    }

    // =========================
    //  수초
    // =========================

    function layoutPlant(p) {
        p.h = H * p.spec.hFrac;
        p.w = p.h * PLANT_ASPECT[p.spec.type];
        p.bottomPx = gravelH * 0.6;
        p.x = clamp(p.spec.nx * W, p.w * 0.45, W - p.w * 0.45);
        p.el.style.width = p.w.toFixed(1) + 'px';
        p.el.style.left = (p.x - p.w / 2).toFixed(1) + 'px';
        p.el.style.bottom = p.bottomPx.toFixed(1) + 'px';
        p.top = H - p.bottomPx - p.h * 0.92;
        p.bottom = H - gravelH + 4;
        p.zoneHalf = Math.max(p.w * 0.5, 14);
    }

    function addPlant() {
        if (state !== 'running' || plants.length >= MAX_PLANTS) return;

        var type = randInt(1, 3);
        var hFrac;
        if (type === 2) hFrac = rand(0.24, 0.36);
        else if (type === 1) hFrac = rand(0.20, 0.32);
        else hFrac = rand(0.17, 0.29);

        var spec = {
            type: type,
            hFrac: hFrac,
            nx: rand(0.06, 0.94),
            tilt: rand(-5, 5)
        };

        var el = document.createElement('div');
        el.className = 'plant';
        var img = document.createElement('img');
        img.src = './img/guppy/plant_' + type + '.webp';
        img.alt = '';
        img.draggable = false;
        el.appendChild(img);
        plantLayer.appendChild(el);

        var p = { el: el, spec: spec, x: 0, w: 0, h: 0, bottomPx: 0, top: 0, bottom: 0, zoneHalf: 0 };
        el.style.setProperty('--tilt', spec.tilt.toFixed(1) + 'deg');
        layoutPlant(p);

        el.classList.add('dropping');
        setTimeout(function () { el.classList.remove('dropping'); }, 520);

        plants.push(p);

        if (plants.length >= MAX_PLANTS) {
            plantBtn.disabled = true;
            plantBtn.title = '수초가 가득 찼어요';
        }
    }

    function isHidden(f) {
        for (var i = 0; i < plants.length; i++) {
            var p = plants[i];
            if (Math.abs(f.x - p.x) <= p.zoneHalf && f.y >= p.top && f.y <= p.bottom) return true;
        }
        return false;
    }

    // =========================
    //  출산 · 성장 · 포식
    // =========================

    function giveBirth(adult) {
        if (state !== 'running') return;
        adult.chaseCooldown = Math.max(adult.chaseCooldown, rand(2.0, 3.5));
        var n = randInt(BIRTH_MIN, BIRTH_MAX);
        for (var i = 0; i < n; i++) {
            if (totalFish() >= MAX_FISH) break;
            var bx = adult.x - Math.cos(adult.angle) * adultW * 0.24 + rand(-5, 5);
            var by = adult.y + adultH * 0.38 + rand(-4, 6);
            spawnFry(bx, by, true);
        }
        if (totalFish() >= MAX_FISH) triggerCollapse();
    }

    function growUp(f) {
        if (f.kind !== 'fry' || f.dead) return;
        if (f.predator && f.predator.prey === f) f.predator.prey = null;
        f.predator = null;
        f.kind = 'adult';
        f.el.classList.remove('fry');
        f.el.classList.add('adult');
        f.el.style.width = adultW.toFixed(1) + 'px';
        f.img.src = ADULT_SRC;
        f.age = 0;
        f.birthAcc = 0;
        f.speed = rand(26, 40) * speedScale();
        fryCount--;
        adultCount++;
        updateCounter();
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
    }

    function updatePredation(adult, dt) {
        if (adult.prey && (adult.prey.dead || adult.prey.hidden)) dropPrey(adult);

        if (adult.prey) {
            adult.chaseTimer -= dt;
            if (adult.chaseTimer <= 0) {
                dropPrey(adult);
                adult.chaseCooldown = rand(1.0, 2.2);
                return;
            }
            var p = adult.prey;
            var d = Math.sqrt((p.x - adult.x) * (p.x - adult.x) + (p.y - adult.y) * (p.y - adult.y));
            if (d < adultW * 0.28) {
                eat(adult, p);
                adult.prey = null;
                adult.chaseCooldown = rand(0.7, 1.6);
            }
            return;
        }

        if (adult.chaseCooldown > 0) {
            adult.chaseCooldown -= dt;
            return;
        }

        var sight = W * SIGHT_FRAC;
        var sight2 = sight * sight;
        var best = null;
        var bd = sight2;
        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            if (f.kind !== 'fry' || f.hidden || f.dead || f.graceMs > 0) continue;
            var dx = f.x - adult.x;
            var dy = f.y - adult.y;
            var d2 = dx * dx + dy * dy;
            if (d2 < bd) {
                bd = d2;
                best = f;
            }
        }
        if (best) {
            adult.prey = best;
            best.predator = adult;
            adult.chaseTimer = rand(2.4, 4.0);
        }
    }

    function nearestHidePoint(f) {
        var best = null;
        var bd = Infinity;
        for (var i = 0; i < plants.length; i++) {
            var p = plants[i];
            var hy = p.bottom - (p.bottom - p.top) * 0.45;
            var dx = p.x - f.x;
            var dy = hy - f.y;
            var d2 = dx * dx + dy * dy;
            if (d2 < bd) {
                bd = d2;
                best = { x: p.x, y: hy };
            }
        }
        return best;
    }

    // =========================
    //  헤엄 물리
    // =========================

    function steerAndMove(f, dt) {
        var isAdult = f.kind === 'adult';
        var w = isAdult ? adultW : fryW;
        var h = isAdult ? adultH : fryH;
        var padX = Math.max(7, w * 0.42);
        var padY = Math.max(5, h * 0.55);
        var x0 = padX, x1 = W - padX;
        var y0 = waterTop + padY, y1 = waterBottom - padY;

        if (f.kind === 'fry' && f.predator && !f.predator.dead && f.predator.prey === f) {
            // 쫓기면 가까운 수초로 숨으러 도망 (수초가 없으면 성체 반대 방향)
            var safe = nearestHidePoint(f);
            if (safe) f.targetAngle = Math.atan2(safe.y - f.y, safe.x - f.x);
            else f.targetAngle = Math.atan2(f.y - f.predator.y, f.x - f.predator.x);
        } else if (f.prey && !f.prey.dead) {
            f.targetAngle = Math.atan2(f.prey.y - f.y, f.prey.x - f.x);
        } else {
            f.turnTimer -= dt;
            if (f.turnTimer <= 0) {
                f.targetAngle = f.angle + rand(-1.1, 1.1);
                if (Math.random() < 0.3) f.targetAngle = rand(0, Math.PI * 2);
                f.turnTimer = rand(0.9, 2.8);
            }

            // 벽에 가까워지면 미리 부드럽게 방향을 꺾음
            var lookX = w * 1.15;
            var lookY = h * 1.9;
            if (f.x - x0 < lookX && Math.cos(f.angle) < -0.15) {
                f.targetAngle = Math.atan2(Math.sin(f.angle), -Math.cos(f.angle));
            } else if (x1 - f.x < lookX && Math.cos(f.angle) > 0.15) {
                f.targetAngle = Math.atan2(Math.sin(f.angle), -Math.cos(f.angle));
            }
            if (f.y - y0 < lookY && Math.sin(f.angle) < -0.15) {
                f.targetAngle = Math.atan2(-Math.sin(f.angle), Math.cos(f.angle));
            } else if (y1 - f.y < lookY && Math.sin(f.angle) > 0.15) {
                f.targetAngle = Math.atan2(-Math.sin(f.angle), Math.cos(f.angle));
            }
        }

        var diff = normAngle(f.targetAngle - f.angle);
        var maxTurn = (f.prey ? 3.8 : 2.2) * dt;
        f.angle = normAngle(f.angle + clamp(diff, -maxTurn, maxTurn));

        var sp = f.speed * (f.prey ? 1.42 : 1);
        if (f.kind === 'fry' && f.predator) sp *= 1.45;
        if (f.hidden) sp *= 0.55;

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
                if (f.age >= GROW_MS) growUp(f);
                if (f.kind === 'fry') {
                    var hid = isHidden(f);
                    if (hid !== f.hidden) {
                        f.hidden = hid;
                        f.el.classList.toggle('hidden', hid);
                    }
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
    //  붕괴 연출
    // =========================

    function buildCracks() {
        cracksSvg.innerHTML = '';
        var NS = 'http://www.w3.org/2000/svg';
        var impacts = [
            [15, 15], [84, 22], [52, 60], [9, 46], [70, 52]
        ];
        for (var i = 0; i < impacts.length; i++) {
            var ox = impacts[i][0], oy = impacts[i][1];
            var branches = randInt(4, 6);
            for (var b = 0; b < branches; b++) {
                var ang = (Math.PI * 2 * b) / branches + rand(-0.4, 0.4);
                var x = ox, y = oy;
                var d = 'M ' + x.toFixed(1) + ' ' + y.toFixed(1);
                var segs = randInt(3, 5);
                var len = rand(8, 20);
                for (var s = 0; s < segs; s++) {
                    ang += rand(-0.6, 0.6);
                    x += Math.cos(ang) * len;
                    y += Math.sin(ang) * len;
                    x = clamp(x, 0, 100);
                    y = clamp(y, 0, 64.5);
                    d += ' L ' + x.toFixed(1) + ' ' + y.toFixed(1);
                    len *= rand(0.62, 0.9);
                }
                var delay = (Math.random() * 0.25).toFixed(2) + 's';
                for (var c = 0; c < 2; c++) {
                    var path = document.createElementNS(NS, 'path');
                    path.setAttribute('d', d);
                    path.setAttribute('pathLength', '100');
                    path.setAttribute('class', c === 0 ? 'crack-dark' : 'crack-light');
                    path.style.animationDelay = delay;
                    cracksSvg.appendChild(path);
                }
            }
        }
    }

    var fallers = [];
    var fallRaf = 0;
    var fallLast = 0;

    function startFall(o) {
        fallers.push(o);
        if (!fallRaf) {
            fallLast = performance.now();
            fallRaf = requestAnimationFrame(fallTick);
        }
    }

    function fallTick(now) {
        var dt = Math.min(0.045, Math.max(0, (now - fallLast) / 1000));
        fallLast = now;
        var vh = window.innerHeight + 180;
        var vw = window.innerWidth;

        for (var i = fallers.length - 1; i >= 0; i--) {
            var o = fallers[i];
            o.vy += o.g * dt;
            o.vx *= (1 - 0.35 * dt);
            o.x += o.vx * dt;
            o.y += o.vy * dt;
            o.rot += o.vrot * dt;

            if (o.life !== undefined) {
                o.life -= dt;
                if (o.life <= 0) {
                    o.el.remove();
                    fallers.splice(i, 1);
                    continue;
                }
            }

            o.el.style.transform = 'translate(' + o.x.toFixed(1) + 'px,' + o.y.toFixed(1) + 'px) rotate(' + o.rot.toFixed(1) + 'deg)' + (o.flip ? ' scaleX(-1)' : '');
            if (o.kind === 'sheet') {
                o.el.style.opacity = String(Math.max(0, Math.min(1, o.life / 0.9)));
            }

            if (o.y > vh || o.x < -320 || o.x > vw + 320) {
                o.el.remove();
                fallers.splice(i, 1);
            }
        }

        if (fallers.length) fallRaf = requestAnimationFrame(fallTick);
        else fallRaf = 0;
    }

    function burst() {
        var rect = tank.getBoundingClientRect();
        tank.style.visibility = 'hidden';
        tankWrap.classList.add('is-collapsed');

        // 구피들
        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            if (f.dead) continue;
            var r = f.el.getBoundingClientRect();
            var img = document.createElement('img');
            img.src = f.kind === 'adult' ? ADULT_SRC : FRY_SRC;
            img.className = 'faller-piece';
            img.draggable = false;
            img.style.width = r.width.toFixed(1) + 'px';
            img.style.height = r.height.toFixed(1) + 'px';
            fallLayer.appendChild(img);
            var fcx = r.left + r.width / 2;
            var outF = (fcx - (rect.left + rect.width / 2)) / (rect.width / 2);
            startFall({
                el: img, x: r.left, y: r.top, rot: 0, vrot: rand(-280, 280),
                vx: outF * rand(130, 380) + rand(-90, 90), vy: rand(-340, -40),
                g: 1950, flip: f.dir === -1
            });
        }

        // 수초
        for (var j = 0; j < plants.length; j++) {
            var p = plants[j];
            var pr = p.el.getBoundingClientRect();
            var pimg = document.createElement('img');
            pimg.src = './img/guppy/plant_' + p.spec.type + '.webp';
            pimg.className = 'faller-piece';
            pimg.draggable = false;
            pimg.style.width = pr.width.toFixed(1) + 'px';
            pimg.style.height = pr.height.toFixed(1) + 'px';
            fallLayer.appendChild(pimg);
            var pcx = pr.left + pr.width / 2;
            var outP = (pcx - (rect.left + rect.width / 2)) / (rect.width / 2);
            startFall({
                el: pimg, x: pr.left, y: pr.top, rot: p.spec.tilt, vrot: rand(-130, 130),
                vx: outP * rand(80, 270) + rand(-70, 70), vy: rand(-190, 0),
                g: 1700
            });
        }

        // 유리 조각
        var kinds = ['a', 'b', 'c'];
        for (var k = 0; k < 20; k++) {
            var el = document.createElement('div');
            el.className = 'faller-shard shard-' + kinds[k % 3];
            var sw = rand(16, 54), sh = rand(12, 40);
            el.style.width = sw.toFixed(0) + 'px';
            el.style.height = sh.toFixed(0) + 'px';
            var px, py, ox, oy;
            var side = k % 4;
            if (side === 0) { px = rand(rect.left, rect.right); py = rect.top; ox = 0; oy = -1; }
            else if (side === 1) { px = rect.right - sw * 0.3; py = rand(rect.top, rect.bottom); ox = 1; oy = 0; }
            else if (side === 2) { px = rand(rect.left, rect.right); py = rect.bottom - sh * 0.4; ox = 0; oy = 1; }
            else { px = rect.left - sw * 0.6; py = rand(rect.top, rect.bottom); ox = -1; oy = 0; }
            fallLayer.appendChild(el);
            startFall({
                el: el, x: px, y: py, rot: rand(0, 360), vrot: rand(-430, 430),
                vx: ox * rand(120, 390) + rand(-110, 110),
                vy: oy * rand(60, 240) + rand(-310, -60),
                g: 1900
            });
        }

        // 물방울
        for (var m = 0; m < 34; m++) {
            var drop = document.createElement('div');
            drop.className = 'faller-drop';
            var dd = rand(5, 17);
            drop.style.width = dd.toFixed(1) + 'px';
            drop.style.height = (dd * rand(0.9, 1.5)).toFixed(1) + 'px';
            fallLayer.appendChild(drop);
            startFall({
                el: drop,
                x: rand(rect.left, rect.right - dd),
                y: rand(rect.top + rect.height * 0.08, rect.bottom - rect.height * 0.1),
                rot: 0, vrot: rand(-180, 180),
                vx: rand(-170, 170), vy: rand(-330, -40), g: 1850
            });
        }

        // 쏟아지는 물 한 덩어리
        var sheet = document.createElement('div');
        sheet.className = 'faller-sheet';
        var sheetW = rect.width * 0.96, sheetH = rect.height * 0.62;
        sheet.style.width = sheetW.toFixed(0) + 'px';
        sheet.style.height = sheetH.toFixed(0) + 'px';
        fallLayer.appendChild(sheet);
        startFall({
            el: sheet, x: rect.left + rect.width * 0.02, y: rect.top + rect.height * 0.30,
            rot: 0, vrot: rand(-6, 6), vx: rand(-30, 30), vy: rand(-120, -40),
            g: 1500, kind: 'sheet', life: 1.15
        });

        // 어항 안 정리
        for (var n = 0; n < fishes.length; n++) fishes[n].el.remove();
        fishes = [];
        plants = [];
        plantLayer.innerHTML = '';
        adultCount = 0;
        fryCount = 0;

        controlsEl.hidden = true;
        collapsePanel.hidden = false;
        state = 'collapsed';
    }

    function triggerCollapse() {
        if (state !== 'running') return;
        state = 'collapsing';
        plantBtn.disabled = true;

        tank.classList.add('shaking');

        setTimeout(function () {
            tank.classList.remove('shaking');
            buildCracks();
            tank.classList.add('cracked');

            setTimeout(function () {
                if (state === 'collapsing') burst();
            }, CRACK_MS);
        }, SHAKE_MS);
    }

    // =========================
    //  새 어항 / 리셋
    // =========================

    function resetTank() {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (fallRaf) { cancelAnimationFrame(fallRaf); fallRaf = 0; }
        fallers = [];
        fallLayer.innerHTML = '';
        cracksSvg.innerHTML = '';

        tank.classList.remove('cracked', 'shaking');
        tankWrap.classList.remove('is-collapsed');
        tank.style.visibility = '';
        collapsePanel.hidden = true;
        controlsEl.hidden = false;
        plantBtn.disabled = false;
        plantBtn.title = '';

        for (var i = 0; i < fishes.length; i++) fishes[i].el.remove();
        fishes = [];
        plants = [];
        plantLayer.innerHTML = '';
        adultCount = 0;
        fryCount = 0;

        measure();
        state = 'running';

        // 성체 노란 암컷 구피 1마리로 시작
        spawnAdult(W * 0.42, waterTop + (waterBottom - waterTop) * 0.46);
        updateCounter();

        lastFrame = performance.now();
        rafId = requestAnimationFrame(frame);
    }

    // =========================
    //  리사이즈
    // =========================

    function onResize() {
        if (state !== 'running' && state !== 'collapsing') {
            measure();
            return;
        }
        var oldW = W, oldH = H, oldWT = waterTop, oldWB = waterBottom;
        measure();
        if (!oldW || !oldH) return;

        var rx = W / oldW;
        var ry = (waterBottom - waterTop) / Math.max(1, oldWB - oldWT);

        for (var i = 0; i < fishes.length; i++) {
            var f = fishes[i];
            f.x = clamp(f.x * rx, fryW * 0.5, W - fryW * 0.5);
            f.y = waterTop + (f.y - oldWT) * ry;
            f.y = clamp(f.y, waterTop + fryH * 0.5, waterBottom - fryH * 0.5);
            f.el.style.width = (f.kind === 'adult' ? adultW : fryW).toFixed(1) + 'px';
            f.speed = (f.kind === 'adult' ? rand(26, 40) : rand(17, 27)) * speedScale();
        }
        for (var j = 0; j < plants.length; j++) layoutPlant(plants[j]);
    }

    // =========================
    //  시작
    // =========================

    plantBtn.addEventListener('click', addPlant);
    resetBtn.addEventListener('click', function () {
        if (state === 'collapsed') resetTank();
    });
    window.addEventListener('resize', onResize);

    resetTank();

})();
