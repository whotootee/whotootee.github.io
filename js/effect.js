const breads = [
    "./img/mouse1.png",
    "./img/mouse2.png",
    "./img/mouse3.png"
];


document.addEventListener("click", function(e) {

    const count = 15;

    for(let i = 0; i < count; i++) {

        const bread = document.createElement("img");

        bread.src = breads[
            Math.floor(Math.random() * breads.length)
        ];

        bread.style.position = "fixed";
        bread.style.width = "40px";
        bread.style.pointerEvents = "none";
        bread.style.zIndex = "9999";


        document.body.appendChild(bread);


        let x = e.clientX;
        let y = e.clientY;


        bread.style.left = x + "px";
        bread.style.top = y + "px";


        // 초기 속도
        let dx = (Math.random() - 0.5) * 12;

        let dy = -(Math.random() * 12 + 5);


        // 중력
        let gravity = 0.35;


        let opacity = 1;


        function animate(){

            x += dx;
            y += dy;

            // 중력 적용
            dy += gravity;


            bread.style.left = x + "px";
            bread.style.top = y + "px";


            opacity -= 0.015;
            bread.style.opacity = opacity;


            if(opacity <= 0){
                bread.remove();
                return;
            }


            requestAnimationFrame(animate);
        }


        animate();

    }

});