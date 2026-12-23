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

const trays = {
  long: document.getElementById("tray-long"),
  short: document.getElementById("tray-short")
};

const paginations = {
  long: document.getElementById("pagination-long"),
  short: document.getElementById("pagination-short")
};

const modal = document.getElementById("modal");
const modalTitle = modal.querySelector(".title");
const modalContent = document.getElementById("modalContent");
const closeBtn = document.getElementById("close-modal");
const diaryCount = document.getElementById("diary-count");


// ======================
// STATE
// ======================

const PER_TRAY = 8;

// 위쪽: 긴 다이어리(머핀) / 아래쪽: 짧은 다이어리(크루아상)
const TRAY_IMAGES = {
  long: "../img/muffin.webp",
  short: "../img/croissant.webp"
};

// kind === "short" → 짧은 다이어리 트레이, 그 외(없음·"long") → 긴 다이어리 트레이
function trayKindOf(data) {
  return data && data.kind === "short" ? "short" : "long";
}

let items = { long: [], short: [] };
let page = { long: 0, short: 0 };

// 지금 열려 있는 일기 id
let currentId = null;

// 이 페이지에서 pushState로 모달을 연 경우 true
let openedViaPush = false;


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

function openDiary(data, { push = false } = {}) {
  if (!data) return;

  currentId = data.id;

  modalTitle.textContent = data.title || "Diary";

  modalContent.innerHTML = `
    <div class="entry-content">${escapeHTML((data.content ?? "").trim())}</div>

    <div class="entry-footer">
      <div class="entry-date">${formatDate(data.createdAt)}</div>
      <button type="button" class="copy-link" id="copy-link">링크 복사</button>
    </div>
  `;

  const copyBtn = document.getElementById("copy-link");
  if (copyBtn) {
    copyBtn.addEventListener("click", () => copyShareLink(copyBtn));
  }

  modalContent.scrollTop = 0;
  modal.classList.remove("hidden");

  if (push) {
    openedViaPush = true;
    pushId(data.id);
  }
}

function closeModal({ fromPop = false } = {}) {
  if (!modal.classList.contains("hidden")) {
    modal.classList.add("hidden");
    currentId = null;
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

function locate(id) {
  for (const kind of ["long", "short"]) {
    const index = items[kind].findIndex((data) => data.id === id);
    if (index >= 0) {
      return { kind, index, data: items[kind][index] };
    }
  }
  return null;
}

function openFromId(id) {
  const found = locate(id);

  if (!found) return false;

  const targetPage = Math.floor(found.index / PER_TRAY);

  if (targetPage !== page[found.kind]) {
    page[found.kind] = targetPage;
    renderTray(found.kind);
  }

  openDiary(found.data);

  return true;
}


modal.addEventListener("click", (e) => {
  if (e.target === modal) {
    closeModal();
  }
});

if (closeBtn) {
  closeBtn.addEventListener("click", () => closeModal());
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !modal.classList.contains("hidden")) {
    closeModal();
  }
});

window.addEventListener("popstate", () => {
  const id = idFromUrl();

  if (!id) {
    closeModal({ fromPop: true });
    return;
  }

  if (!openFromId(id)) {
    closeModal({ fromPop: true });
    replaceId(null);
  }
});


// ======================
// LOAD DIARY
// ======================

async function loadDiary() {
  items = { long: [], short: [] };

  const q = query(
    collection(db, "diary"),
    orderBy("createdAt", "desc")
  );

  const snapshot = await getDocs(q);

  snapshot.forEach((doc) => {
    const data = {
      id: doc.id,
      ...doc.data()
    };

    items[trayKindOf(data)].push(data);
  });

  // ?id=... 로 들어온 경우: 해당 일기가 있는 트레이 페이지로 이동
  const wantedId = idFromUrl();
  const found = wantedId ? locate(wantedId) : null;

  if (found) {
    page[found.kind] = Math.floor(found.index / PER_TRAY);
  }

  if (diaryCount) {
    diaryCount.textContent = `긴 다이어리 ${items.long.length} · 짧은 다이어리 ${items.short.length}`;
  }

  renderTray("long");
  renderTray("short");

  if (wantedId) {
    if (found) {
      openFromId(wantedId);
    } else {
      // 없는 글이거나 삭제된 글 → URL만 정리
      replaceId(null);
    }
  }
}


// ======================
// DRAW TRAY
// ======================

function renderTray(kind) {
  const tray = trays[kind];
  if (!tray) return;

  tray.innerHTML = "";

  const list = items[kind];

  const totalPages = Math.max(1, Math.ceil(list.length / PER_TRAY));
  if (page[kind] >= totalPages) page[kind] = totalPages - 1;

  const start = page[kind] * PER_TRAY;
  const current = list.slice(start, start + PER_TRAY);

  current.forEach((data, i) => {
    if (!positions[i]) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = kind === "short" ? "bread-btn croissant" : "bread-btn";
    btn.setAttribute("aria-label", data.title || "Diary");

    btn.innerHTML = `
      <img src="${TRAY_IMAGES[kind]}" alt="">
      <span class="steam"></span>
    `;

    btn.style.left = positions[i].left + "%";
    btn.style.top = positions[i].top + "%";

    btn.onclick = () => {
      openDiary(data, { push: true });
    };

    tray.appendChild(btn);
  });

  renderPagination(kind);
}


// ======================
// DATE
// ======================

function formatDate(ts) {
  if (!ts) return "";

  const date = ts.toDate ? ts.toDate() : new Date(ts);

  return date.toLocaleString("ko-KR", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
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

  const textarea = document.createElement("textarea");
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
  const ok = await copyToClipboard(location.href);

  button.textContent = ok ? "복사됨!" : "복사 실패";
  button.classList.toggle("copied", ok);

  clearTimeout(button._copyTimer);
  button._copyTimer = setTimeout(() => {
    button.textContent = "링크 복사";
    button.classList.remove("copied");
  }, 1600);
}


// ======================
// HTML ESCAPE
// ======================

function escapeHTML(text) {
  const div = document.createElement("div");
  div.textContent = text ?? "";
  return div.innerHTML;
}


// ======================
// PAGINATION
// ======================

function renderPagination(kind) {
  const pagination = paginations[kind];
  if (!pagination) return;

  pagination.innerHTML = "";

  const totalPages = Math.ceil(items[kind].length / PER_TRAY);

  for (let i = 0; i < totalPages; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = i + 1;

    if (i === page[kind]) {
      btn.style.fontWeight = "bold";
      btn.setAttribute("aria-current", "page");
    }

    btn.onclick = () => {
      page[kind] = i;
      renderTray(kind);
    };

    pagination.appendChild(btn);
  }
}


loadDiary();
