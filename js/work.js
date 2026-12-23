import { db } from "./firebase.js";

import {
    collection,
    getDocs,
    orderBy,
    query
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";


// ======================
// DOM
// ======================

const field =
    document.getElementById("goose-field");


// 팝업
const modal =
    document.getElementById("modal");

const modalTitle =
    document.getElementById("modal-title");

const modalContent =
    document.getElementById("modal-content");

const closeModalBtn =
    document.getElementById("close-modal");


const angryGooseContainer =
    document.getElementById("angry-goose-container");

const gooseMuteButton =
    document.getElementById("goose-mute");

const gooseCount =
    document.getElementById("goose-count");

// ======================
// GOOSE BGM
// ======================

const gooseBGM = [
    "./bgm/goose1.mp3",
    "./bgm/goose2.mp3",
    "./bgm/goose3.mp3"
];

const audio = new Audio();
audio.volume = 0.5;


// 물소리
const poolAudio =
    document.getElementById("bgm");


// ======================
// 거위 BGM 재생
// ======================

function playRandomGooseBGM() {

    const randomBGM =
        gooseBGM[
            Math.floor(Math.random() * gooseBGM.length)
        ];

    console.log("재생:", randomBGM);

    audio.src = randomBGM;

    audio.play().catch(() => {
        console.log("거위 BGM 자동재생이 차단되었습니다.");
    });
}


// 곡이 끝나면 다음 곡
audio.addEventListener("ended", () => {
    playRandomGooseBGM();
});


// ======================
// 모든 BGM 시작
// ======================

function startAllBGM() {

    // 물소리
    if (poolAudio) {

        poolAudio.play().catch(() => {
            console.log("물소리 재생 실패");
        });

    }


    // 거위 소리
    audio.play().catch(() => {
        console.log("거위 BGM 재생 실패");
    });

}


// ======================
// 모바일 첫 터치 대응
// ======================

document.addEventListener(
    "pointerdown",
    () => {

        startAllBGM();

    },
    {
        once: true
    }
);


// ======================
// 페이지 진입 시도
// ======================

playRandomGooseBGM();

// ======================
// DATA
// ======================

let allReviews = [];

// 지금 열려 있는 리뷰 id
let currentReviewId = null;

// 이 페이지에서 pushState로 모달을 연 경우 true
let openedViaPush = false;


// ======================
// GOOSE IMAGE
// ======================

const gooseImages = {

    novel: "./img/goose.webp",

    poetry: "./img/goose2.webp",

    nonfiction: "./img/goose3.webp",

    etc: "./img/goose4.webp"

};


// ======================
// CATEGORY NAME
// ======================

const categoryNames = {

    novel: "소설",

    poetry: "시",

    nonfiction: "비문학",

    etc: "기타"

};


// ======================
// URL (?id=...)
// ======================

function currentUrl() {

    return location.pathname + location.search + location.hash;

}


function urlWithId(id) {

    const url = new URL(location.href);


    if (id) {

        url.searchParams.set("id", id);

    } else {

        url.searchParams.delete("id");

    }


    return url.pathname + url.search + url.hash;

}


function idFromUrl() {

    return new URLSearchParams(location.search).get("id");

}


function pushId(id) {

    const next = urlWithId(id);

    if (next === currentUrl()) return;

    history.pushState({ id }, "", next);

}


function replaceId(id) {

    const next = urlWithId(id);

    if (next === currentUrl()) return;

    history.replaceState({ id: id || null }, "", next);

}


// ======================
// MODAL
// ======================

// 닫기 버튼
if (closeModalBtn) {

    closeModalBtn.addEventListener("click", () => {

        closeReviewModal();

    });

}


// 팝업 바깥 클릭 → 닫기
if (modal) {

    modal.addEventListener("click", (event) => {

        if (event.target === modal) {

            closeReviewModal();

        }

    });

}


// Escape 키 → 닫기
document.addEventListener("keydown", (event) => {

    if (
        event.key === "Escape" &&
        modal &&
        !modal.classList.contains("hidden")
    ) {

        closeReviewModal();

    }

});


// 브라우저 뒤로/앞으로 가기 → 모달 열기/닫기
window.addEventListener("popstate", () => {

    const id = idFromUrl();


    if (!id) {

        closeReviewModal({ fromPop: true });

        return;

    }


    if (!openReviewFromId(id)) {

        closeReviewModal({ fromPop: true });

        replaceId(null);

    }

});


// ======================
// OPEN MODAL
// ======================

function openReviewModal(review, { push = false } = {}) {

    if (!review) return;


    currentReviewId = review.id;


    const genre =
        categoryNames[review.genre] || "기타";


    modalTitle.textContent =
        genre;


    modalContent.innerHTML = `
        <div class="modal-review-title">
            ${escapeHTML(review.title || "Review")}
        </div>

        <div class="review-text">${escapeHTML(review.content || "")}</div>

        <div class="review-footer">
            <div class="review-date">
                ${formatDate(review.createdAt)}
            </div>

            <button type="button" class="copy-link" id="copy-link">
                링크 복사
            </button>
        </div>
    `;


    const copyBtn =
        document.getElementById("copy-link");

    if (copyBtn) {

        copyBtn.addEventListener("click", () => {

            copyShareLink(copyBtn);

        });

    }


    modalContent.scrollTop = 0;

    modal.classList.remove("hidden");


    if (push) {

        openedViaPush = true;

        pushId(review.id);

    }

}


function closeReviewModal({ fromPop = false } = {}) {

    if (modal && !modal.classList.contains("hidden")) {

        modal.classList.add("hidden");

        currentReviewId = null;

    }


    if (fromPop) {

        openedViaPush = false;

        return;

    }


    if (openedViaPush) {

        openedViaPush = false;

        history.back();

    } else {

        replaceId(null);

    }

}


function openReviewFromId(id) {

    const review =
        allReviews.find((item) => item.id === id);


    if (!review) return false;


    openReviewModal(review);

    return true;

}


// ======================
// LOAD REVIEWS
// ======================

async function loadReviews() {

    allReviews = [];


    const q = query(

        collection(db, "review"),

        orderBy("createdAt", "desc")

    );


    const snapshot =
        await getDocs(q);


    snapshot.forEach((doc) => {

        allReviews.push({

            id: doc.id,

            ...doc.data()

        });

    });


    // 거위 생성
    renderGeese();


    // ?id=... 로 들어온 경우 해당 리뷰 모달 열기
    const wantedId = idFromUrl();

    if (wantedId) {

        if (!openReviewFromId(wantedId)) {

            // 없는 글이거나 삭제된 리뷰 → URL만 정리
            replaceId(null);

        }

    }

}


// ======================
// RENDER GEESE
// ======================

function renderGeese() {

    field.innerHTML = "";


    allReviews.forEach((review) => {

        createGoose(review);

    });


    if (gooseCount) {

        const count = allReviews.length;

        gooseCount.textContent =
            count === 1 ? "1 goose" : `${count} geese`;

    }

}


// ======================
// CREATE GOOSE
// ======================

function createGoose(review) {

    const goose =
        document.createElement("img");


    goose.className =
        "goose";


    goose.src =
        gooseImages[review.genre] || gooseImages.etc;


    goose.alt =
        `${review.title} 리뷰`;


    // 리뷰 ID 저장
    goose.dataset.reviewId =
        review.id;


    // ======================
    // 랜덤 시작 위치
    // ======================

    const fieldWidth =
        field.clientWidth;

    const fieldHeight =
        field.clientHeight;


    const gooseWidth = 80;
    const gooseHeight = 80;


    const x =
        Math.random() *
        Math.max(
            0,
            fieldWidth - gooseWidth
        );


    const y =
        Math.random() *
        Math.max(
            0,
            fieldHeight - gooseHeight
        );


    goose.style.left =
        `${x}px`;

    goose.style.top =
        `${y}px`;


    // ======================
    // 거위 클릭
    // ======================

    goose.addEventListener("click", () => {

        openReviewModal(review, { push: true });

    });


    field.appendChild(goose);


    // 움직임 시작
    moveGoose(goose);

}


// ======================
// GOOSE MOVEMENT
// ======================

function moveGoose(goose) {

    const fieldWidth =
        field.clientWidth;

    const fieldHeight =
        field.clientHeight;


    const gooseWidth =
        goose.offsetWidth || 80;

    const gooseHeight =
        goose.offsetHeight || 80;


    const maxX =
        Math.max(
            0,
            fieldWidth - gooseWidth
        );


    const maxY =
        Math.max(
            0,
            fieldHeight - gooseHeight
        );


    const newX =
        Math.random() * maxX;


    const newY =
        Math.random() * maxY;


    const currentX =
        parseFloat(goose.style.left) || 0;


    const currentY =
        parseFloat(goose.style.top) || 0;


    // ======================
    // 방향
    // ======================

    if (newX < currentX) {

        goose.style.transform =
            "scaleX(-1)";

    } else {

        goose.style.transform =
            "scaleX(1)";

    }


    // ======================
    // 잠깐 멈추기
    // ======================

    if (Math.random() < 0.35) {

        setTimeout(() => {

            moveGoose(goose);

        }, randomNumber(800, 3000));


        return;

    }


    // ======================
    // 이동 거리
    // ======================

    const distance =
        Math.sqrt(

            Math.pow(
                newX - currentX,
                2
            )

            +

            Math.pow(
                newY - currentY,
                2
            )

        );


    const speed =
        randomNumber(30, 100);


    const duration =
        Math.max(
            800,
            distance / speed * 1000
        );


    // ======================
    // 이동
    // ======================

    goose.style.transition = `
        left ${duration}ms linear,
        top ${duration}ms linear,
        transform 300ms ease
    `;


    goose.style.left =
        `${newX}px`;

    goose.style.top =
        `${newY}px`;


    // ======================
    // 다음 행동
    // ======================

    setTimeout(() => {

        moveGoose(goose);

    }, duration + randomNumber(100, 800));

}


// ======================
// DATE
// ======================

function formatDate(ts) {

    if (!ts) return "";


    const date =
        ts.toDate
            ? ts.toDate()
            : new Date(ts);


    return date.toLocaleString(

        "ko-KR",

        {

            year: "numeric",

            month: "2-digit",

            day: "2-digit",

            hour: "2-digit",

            minute: "2-digit"

        }

    );

}


// ======================
// RANDOM
// ======================

function randomNumber(min, max) {

    return Math.random() *
        (max - min) +
        min;

}


// ======================
// HTML ESCAPE
// ======================

function escapeHTML(text) {

    const div =
        document.createElement("div");


    div.textContent =
        text ?? "";


    return div.innerHTML;

}


// ======================
// COPY LINK
// ======================

async function copyToClipboard(text) {

    if (navigator.clipboard && window.isSecureContext) {

        try {

            await navigator.clipboard.writeText(text);

            return true;

        } catch (e) {

            // 아래 fallback 시도

        }

    }


    const textarea =
        document.createElement("textarea");

    textarea.value = text;

    textarea.setAttribute("readonly", "");

    textarea.style.position = "fixed";

    textarea.style.top = "-1000px";

    textarea.style.opacity = "0";


    document.body.appendChild(textarea);

    textarea.select();


    let ok = false;

    try {

        ok = document.execCommand("copy");

    } catch (e) {

        ok = false;

    }


    textarea.remove();

    return ok;

}


async function copyShareLink(button) {

    const ok =
        await copyToClipboard(location.href);


    button.textContent =
        ok ? "복사됨!" : "복사 실패";

    button.classList.toggle("copied", ok);


    clearTimeout(button._copyTimer);

    button._copyTimer = setTimeout(() => {

        button.textContent = "링크 복사";

        button.classList.remove("copied");

    }, 1600);

}


// ANGRY GOOSE

const doodoong = new Audio("./bgm/doodoong.mp3");

if (gooseMuteButton) {

    gooseMuteButton.addEventListener("click", () => {

        // 화난 거위 등장
        angryGooseContainer.classList.remove("hidden");

        // 효과음 재생
        doodoong.currentTime = 0;
        doodoong.play();

        // 4초 후 사라짐
        setTimeout(() => {
            angryGooseContainer.classList.add("hidden");
        }, 4000);

    });

}


// ======================
// START
// ======================

loadReviews();
