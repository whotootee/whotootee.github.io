import { db } from "./firebase.js";

import {
  collection,
  getDocs,
  orderBy,
  query,
  addDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";


// ======================
// DOM
// ======================

const guestName = document.getElementById("guestName");
const guestContent = document.getElementById("guestContent");
const guestSubmit = document.getElementById("guestSubmit");

const guestbookList = document.getElementById("guestbookList");


// ======================
// LOAD GUESTBOOK
// ======================

async function loadGuestbook(){

  guestbookList.innerHTML = "";


  const q = query(
    collection(db, "guestbook"),
    orderBy("createdAt", "desc")
  );


  const snapshot = await getDocs(q);


  snapshot.forEach(doc=>{

    const data = doc.data();


    // 방명록 하나
    const item = document.createElement("div");

    item.className = "guestbook-item";


    // ======================
    // HEADER
    // ======================

    const header = document.createElement("div");

    header.className = "guestbook-header";


    const name = document.createElement("span");

    name.className = "guestbook-name";

    name.textContent = data.name ?? "이름 없음";


    const date = document.createElement("span");

    date.className = "guestbook-date";

    date.textContent = formatDate(data.createdAt);


    header.appendChild(name);

    header.appendChild(date);


    // ======================
    // CONTENT
    // ======================

    const content = document.createElement("div");

    content.className = "guestbook-content";

    content.textContent = data.content ?? "";


    // ======================
    // APPEND
    // ======================

    item.appendChild(header);

    item.appendChild(content);

    guestbookList.appendChild(item);

  });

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
// WRITE GUESTBOOK
// ======================

if(guestSubmit){

  guestSubmit.onclick = async ()=>{


    const name =
      guestName.value.trim();


    const content =
      guestContent.value.trim();


    if(!name || !content){

      alert("이름과 내용을 입력하세요.");

      return;

    }


    try{

      await addDoc(collection(db, "guestbook"),{

        name:name,

        content:content,

        createdAt:serverTimestamp()

      });


      alert("등록 완료");


      // 입력칸 비우기
      guestName.value = "";

      guestContent.value = "";


      // 목록 다시 불러오기
      loadGuestbook();


    }catch(error){

      console.error("방명록 등록 오류:", error);

      alert("등록에 실패했습니다.");

    }

  };

}


// ======================
// INITIAL LOAD
// ======================

loadGuestbook();