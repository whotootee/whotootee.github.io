import { db, auth } from "./firebase.js";

import {
    collection,
    getDocs,
    orderBy,
    query,
    addDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";


// ======================
// DOM
// ======================

const field =
    document.getElementById("goose-field");

const reviewWrite =
    document.getElementById("review-write");

const reviewForm =
    document.getElementById("review-form");


// 팝업
const modal =
    document.getElementById("modal");

const modalTitle =
    document.getElementById("modal-title");

const modalContent =
    document.getElementById("modal-content");

const closeModal =
    document.getElementById("close-modal");


const angryGooseContainer =
    document.getElementById("angry-goose-container");

const gooseMuteButton =
    document.getElementById("goose-mute");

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
// AUTH
// ======================

onAuthStateChanged(auth, (user) => {

    if (!reviewWrite) return;

    if (user) {

        reviewWrite.classList.remove("hidden");

    } else {

        reviewWrite.classList.add("hidden");

    }

});


// ======================
// MODAL
// ======================

// 닫기 버튼
if (closeModal) {

    closeModal.addEventListener("click", () => {

        modal.classList.add("hidden");

    });

}


// 팝업 바깥 클릭 → 닫기
if (modal) {

    modal.addEventListener("click", (event) => {

        if (event.target === modal) {

            modal.classList.add("hidden");

        }

    });

}


// ======================
// OPEN MODAL
// ======================

function openReviewModal(review) {

    const genre =
        categoryNames[review.genre] || "기타";

    modalTitle.textContent =
        genre;

    modalContent.innerHTML = `
        <div class="modal-review-title">
            ${escapeHTML(review.title || "Review")}
        </div>

        <div class="review-text">${escapeHTML(review.content || "")}</div>

        <div class="review-date">
            ${formatDate(review.createdAt)}
        </div>
    `;

    modal.classList.remove("hidden");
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

}


// ======================
// RENDER GEESE
// ======================

function renderGeese() {

    field.innerHTML = "";


    allReviews.forEach((review) => {

        createGoose(review);

    });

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

        openReviewModal(review);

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
// WRITE REVIEW
// ======================

if (reviewForm) {

    reviewForm.addEventListener(
        "submit",
        async (event) => {

            event.preventDefault();


            const user =
                auth.currentUser;


            if (!user) {

                alert("로그인이 필요합니다.");

                return;

            }


            const genre =
                document
                    .getElementById("review-category")
                    .value;


            const title =
                document
                    .getElementById("review-title")
                    .value
                    .trim();


            const content =
                document
                    .getElementById("review-content")
                    .value
                    .trim();


            if (!genre || !title || !content) {

                alert(
                    "분류, 제목, 내용을 입력하세요."
                );

                return;

            }


            try {

                await addDoc(

                    collection(db, "review"),

                    {

                        genre: genre,

                        title: title,

                        content: content,

                        createdAt:
                            serverTimestamp()

                    }

                );


                reviewForm.reset();


                // 다시 불러오기
                await loadReviews();


            } catch (error) {

                console.error(
                    "리뷰 등록 실패:",
                    error
                );

                alert(
                    "리뷰 등록에 실패했습니다."
                );

            }

        }
    );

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
        text;


    return div.innerHTML;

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

