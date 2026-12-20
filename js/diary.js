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

const tray = document.getElementById("tray");
const pagination = document.getElementById("pagination");

const modal = document.getElementById("modal");
const modalContent = document.getElementById("modalContent");
const closeBtn = document.querySelector(".close");


// ======================
// MODAL
// ======================

modal.onclick = (e) => {

  if(e.target === modal){
    modal.classList.add("hidden");
  }

};


if(closeBtn){

  closeBtn.onclick = () => {
    modal.classList.add("hidden");
  };

}



// ======================
// DIARY DATA
// ======================

const PER_TRAY = 8;

let allData = [];

let page = 0;



const positions = [

  { left: 12, top: 15 }, 
  { left: 32, top: 15 },
  { left: 52, top: 15 },
  { left: 72, top: 15 },

  { left: 12, top: 50 }, 
  { left: 32, top: 50 },
  { left: 52, top: 50 },
  { left: 72, top: 50 }

];



// ======================
// LOAD DIARY
// ======================

async function loadDiary(){

  allData = [];


  const q = query(
    collection(db,"diary"),
    orderBy("createdAt","desc")
  );


  const snapshot = await getDocs(q);



  snapshot.forEach(doc=>{

    allData.push({

      id: doc.id,
      ...doc.data()

    });

  });



  renderTray();

}



// ======================
// DRAW TRAY
// ======================

function renderTray(){

  tray.innerHTML = "";


  const start = page * PER_TRAY;

  const end = start + PER_TRAY;


  const current = allData.slice(start,end);



  current.forEach((data,i)=>{


    if(!positions[i]) return;



    const btn = document.createElement("button");

    btn.className = "bread-btn";



    btn.innerHTML = `

      <img src="../img/muffin.webp">
      
      <span class="steam"></span>

    `;



    btn.style.left = positions[i].left + "%";

    btn.style.top = positions[i].top + "%";




    btn.onclick = ()=>{


      document.querySelector(".title").textContent =
        data.title ?? "Diary";



      modalContent.innerHTML = `

        <div class="entry-content">${(data.content ?? "").trim()}</div>


        <div class="entry-date">
          ${formatDate(data.createdAt)}
        </div>

      `;



      modal.classList.remove("hidden");

    };



    tray.appendChild(btn);


  });



  renderPagination();

}




// ======================
// DATE
// ======================

function formatDate(ts){

  if(!ts) return "";


  const date =
    ts.toDate ? ts.toDate() : new Date(ts);



  return date.toLocaleString("ko-KR",{

    year:"numeric",

    month:"2-digit",

    day:"2-digit",

    hour:"2-digit",

    minute:"2-digit"

  });

}



// ======================
// PAGINATION
// ======================

function renderPagination(){

  pagination.innerHTML = "";


  const totalPages =
    Math.ceil(allData.length / PER_TRAY);



  for(let i=0;i<totalPages;i++){


    const btn = document.createElement("button");


    btn.textContent = i + 1;



    if(i === page){

      btn.style.fontWeight = "bold";

    }



    btn.onclick = ()=>{

      page = i;

      renderTray();

    };



    pagination.appendChild(btn);


  }


}



loadDiary();