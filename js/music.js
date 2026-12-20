const btn = document.getElementById("musicBtn");
const bgm = document.getElementById("bgm");

let isPlaying = false;


// 페이지 들어오면 자동 재생 시도
window.addEventListener("load", () => {

    bgm.volume = 0.5;

    bgm.play()
        .then(() => {

            isPlaying = true;
            btn.classList.add("playing");

        })
        .catch(() => {

            // 아이폰은 자동재생 차단 가능
            console.log("자동재생 차단됨");

        });

});



// 피자 버튼
btn.addEventListener("click", () => {


    if (isPlaying) {

        bgm.pause();

        btn.classList.remove("playing");

        isPlaying = false;


    } else {


        bgm.play();

        btn.classList.add("playing");

        isPlaying = true;


    }

});