// 배경음악: YouTube 플레이어(고추잠자리) → 실패 시 cute.mp3 폴백
(function () {
    const VIDEO_ID = "H0jEBU9IywY";
    const FALLBACK_VOLUME = 0.5;
    const LOAD_TIMEOUT_MS = 10000;

    const btn = document.getElementById("musicBtn");
    const bgm = document.getElementById("bgm");

    let player = null;
    let isReady = false;
    let useFallback = false;
    let wantsPlaying = false;
    let loadTimeout = null;

    function setPlaying(playing) {
        btn.classList.toggle("playing", playing);
    }

    // ---- cute.mp3 폴백 ----
    function syncFallbackUI() {
        setPlaying(!bgm.paused && !bgm.ended);
    }

    bgm.addEventListener("play", syncFallbackUI);
    bgm.addEventListener("pause", syncFallbackUI);

    function playFallback() {
        bgm.volume = FALLBACK_VOLUME;
        const res = bgm.play();
        if (res && res.catch) {
            res.catch(() => setPlaying(false));
        }
    }

    function switchToFallback() {
        if (useFallback) return;
        useFallback = true;
        isReady = false;
        if (loadTimeout) {
            clearTimeout(loadTimeout);
            loadTimeout = null;
        }

        const old = player;
        player = null;
        window.ytMusicPlayer = null;
        if (old) {
            setTimeout(() => {
                try { old.destroy(); } catch (_) {}
            }, 0);
        }

        if (wantsPlaying) {
            playFallback();
        } else {
            setPlaying(false);
        }
    }

    // ---- YouTube 플레이어 ----
    function applyIntent() {
        if (!isReady || !player) return;
        try {
            if (wantsPlaying) {
                player.playVideo();
            } else {
                player.pauseVideo();
            }
        } catch (_) {}
    }

    function onReady() {
        isReady = true;
        if (loadTimeout) {
            clearTimeout(loadTimeout);
            loadTimeout = null;
        }
        try {
            if (player.setVolume) player.setVolume(FALLBACK_VOLUME * 100);
        } catch (_) {}
        if (wantsPlaying) applyIntent();
    }

    function onStateChange(event) {
        const state = event.data;
        if (state === YT.PlayerState.PLAYING || state === YT.PlayerState.BUFFERING) {
            if (wantsPlaying) setPlaying(true);
        } else if (state === YT.PlayerState.PAUSED) {
            setPlaying(false);
        } else if (state === YT.PlayerState.ENDED) {
            if (wantsPlaying) {
                try { event.target.playVideo(); } catch (_) {}
            } else {
                setPlaying(false);
            }
        }
    }

    function onError(event) {
        btn.dataset.ytError = String(event.data);
        console.info("[music] YouTube error", event.data, "- falling back to local audio");
        switchToFallback();
    }

    function createPlayer() {
        if (player || useFallback) return;

        const playerVars = {
            autoplay: 0,
            controls: 0,
            loop: 1,
            playlist: VIDEO_ID,
            playsinline: 1,
            rel: 0
        };
        const origin = window.location.origin;
        if (origin && origin !== "null") {
            playerVars.origin = origin;
        }

        try {
            player = new YT.Player("ytPlayer", {
                width: "200",
                height: "200",
                videoId: VIDEO_ID,
                playerVars: playerVars,
                events: {
                    onReady: onReady,
                    onStateChange: onStateChange,
                    onError: onError
                }
            });
            window.ytMusicPlayer = player;
        } catch (_) {
            switchToFallback();
        }
    }

    function onAPIReady() {
        if (player || useFallback) return;
        createPlayer();
    }

    function loadAPI() {
        if (window.YT && window.YT.Player) {
            onAPIReady();
            return;
        }

        window.onYouTubeIframeAPIReady = onAPIReady;

        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        tag.async = true;
        tag.onerror = () => switchToFallback();
        document.head.appendChild(tag);

        // API가 끝내 준비되지 않으면 폴백
        loadTimeout = setTimeout(() => {
            if (!isReady) switchToFallback();
        }, LOAD_TIMEOUT_MS);
    }

    // ---- 피자 버튼 ----
    btn.addEventListener("click", () => {
        if (useFallback) {
            if (bgm.paused) {
                playFallback();
            } else {
                bgm.pause();
            }
            return;
        }

        wantsPlaying = !wantsPlaying;
        applyIntent();
    });

    loadAPI();
})();
