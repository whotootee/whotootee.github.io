// =========================
// KEY RANDOM POSITION
// =========================

const key = document.querySelector("#key");

const gotchaSound = new Audio("./bgm/gotcha.mp3");
const warningSound = new Audio("./bgm/doodoong.mp3");
const youDieSound = new Audio("./bgm/youdie.mp3");


// 시작 BGM

const bgm = new Audio("./bgm/start.mp3");



let gameEnded = false;


// =========================
// START MESSAGE + BGM
// =========================


const startMessage =
document.querySelector("#start-message");


const startButton =
document.querySelector("#start-button");



startButton.addEventListener("click",()=>{


    // 안내창 제거

    startMessage.style.display = "none";



    // BGM 재생

    bgm.play()
    .catch(()=>{});


});


function placeKeyRandomly() {

    if(window.innerWidth <= 768) {


        key.style.left = "250px";
        key.style.top = "390px";

        return;

    }


    let x;
    let y;


    while(true) {


        // 좌우 100px 여유
        x = Math.random() * 600 + 100;


        // 위쪽 300px, 아래쪽 100px 제외
        y = Math.random() * 370 + 330;



        // 고양이 영역
        const catArea = {

            left:170,
            right:630,

            top:370,
            bottom:640

        };


        const insideCat =

            x > catArea.left &&
            x < catArea.right &&
            y > catArea.top &&
            y < catArea.bottom;



        if(!insideCat) {

            break;

        }

    }


    key.style.left = x + "px";
    key.style.top = y + "px";

}


placeKeyRandomly();




// =========================
// Drag System
// =========================


const objects = document.querySelectorAll(".object");


let dragging = null;

let offsetX = 0;
let offsetY = 0;

let lastX = 0;
let lastY = 0;
let lastTime = 0;

let warningCount = 0;

let catAwake = false;

const cat = document.querySelector("#cat");
const cat3 = document.querySelector("#cat3");
const cat4 = document.querySelector("#cat4");

const gameOverScreen =
document.querySelector("#game-over");

let canRestart = false;


objects.forEach(object => {


    object.addEventListener("pointerdown", e => {

        if(gameEnded) return;


        dragging = object;


        lastX = e.clientX;
        lastY = e.clientY;
        lastTime = Date.now();


        const rect = object.getBoundingClientRect();


        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;


        object.style.zIndex = 300;


        object.setPointerCapture(e.pointerId);

    });


});





window.addEventListener("pointermove", e => {


    if(gameEnded) return;


    if(!dragging) return;


    const now = Date.now();


    const distance = Math.sqrt(
        Math.pow(e.clientX - lastX, 2) +
        Math.pow(e.clientY - lastY, 2)
    );


    const time = now - lastTime;


    const speed = distance / time;


    if(speed > 1.0 && distance > 30){

        wakeCat();

    }


    lastX = e.clientX;
    lastY = e.clientY;
    lastTime = now;



    const room =
    document.querySelector("#room");


    const roomRect =
    room.getBoundingClientRect();



    const x =
    e.clientX - roomRect.left - offsetX;


    const y =
    e.clientY - roomRect.top - offsetY;

    if(!dragging) return;

    dragging.style.left = x + "px";

    dragging.style.top = y + "px";


});

window.addEventListener("pointerup", ()=>{


    if(!dragging) return;


    dragging.style.zIndex =
    dragging.dataset.z ||
    10;


    dragging = null;


});


// =========================
// OPEN DOOR
// =========================


const door = document.querySelector("#door");
const doorLight = document.querySelector("#door-light");

let doorOpened = false;



function openDoor(){

    doorOpened = true;


    door.style.transform =
    "rotateY(-35deg)";


    doorLight.style.opacity = "1";

}



key.addEventListener("click",()=>{


    // 효과음
    gotchaSound.currentTime = 0;
    gotchaSound.play();



    // 문 열기
    openDoor();



    // 열쇠 사라짐
    key.style.transition =
    "opacity 0.3s ease, transform 0.3s ease";


    key.style.opacity = "0";


    key.style.transform =
    "translate(-50%, -50%) scale(1.5)";


    key.style.pointerEvents = "none";



});



door.addEventListener("click",()=>{


    if(doorOpened){

        location.href = "index.html";

    }

});


function wakeCat(){

    if(catAwake) return;


    warningCount++;


    console.log("경고 횟수:", warningCount);



    if(warningCount >= 5){

        gameOver();

        return;

    }



    catAwake = true;


    warningSound.currentTime = 0;
    warningSound.play().catch(()=>{});


    cat.src = "./img/cat/cat2.webp";



    setTimeout(()=>{


        cat.src = "./img/cat/cat1.webp";


        catAwake = false;


    },1500);

}


function gameOver(){

    document.body.classList.add("ended");

    gameEnded = true;

    youDieSound.currentTime = 0;

    youDieSound.play().catch(()=>{});

    // 조작 중지
    dragging = null;

    cat.style.display = "none";

    cat3.style.display = "block";


    // 첫 등장

    cat3.style.transform =
    "translate(-50%, -50%) scale(0.5)";



    setTimeout(()=>{


        cat3.style.transform =
        "translate(-50%, -50%) scale(0.8)";


    },400);



    setTimeout(()=>{


        cat3.style.transform =
        "translate(-50%, -50%) scale(1.2)";


    },800);



    setTimeout(()=>{


        cat3.style.display = "none";



        cat4.style.display = "block";


        cat4.style.transform =
        "translate(-50%, -50%) scale(0.1)";


        setTimeout(()=>{

            cat4.style.transform =
            "translate(-50%, -50%) scale(1)";


        },100);



        setTimeout(()=>{


            gameOverScreen.style.opacity = "1";


            document
            .querySelector("#game-over-text")
            .classList.add("show");


            setTimeout(()=>{

                location.reload();

            },5000);


        },1200);



    },1400);


}
