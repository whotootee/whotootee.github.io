/* =========================================================
   채팅 메모 (chat_memo) — Firebase 웹 버전
   원본: chat_memo.py (채팅처럼 한 줄씩, Tab으로 화자 전환)

   Firestore 구조
     chat_memo/{roomId}                     { name, labels, messageCount, createdAt, updatedAt }
     chat_memo/{roomId}/messages/{msgId}    { speaker, text, createdAt }

   - 로그인 사용자(auth.currentUser != null): 방 생성·이름 변경·삭제, 메모 작성·수정·삭제
   - 방문자(비로그인): 방 목록과 메모 읽기만 가능
   ========================================================= */

import { db, auth } from "./firebase.js";
import {
  collection,
  doc,
  onSnapshot,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
  increment,
  Timestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";

const ROOMS_COLLECTION = "chat_memo";
const DEFAULT_LABELS = { me: "나", other: "반문" };
const MAX_NAME_LEN = 80;
const MAX_LABEL_LEN = 24;
const MAX_MESSAGE_LEN = 100000;

const THEME_KEY = "chatMemo.theme";
const SIDEBAR_KEY = "chatMemo.sidebarCollapsed";
const ACTIVE_ROOM_KEY = "chatMemo.activeRoomId";

const RULE_TEXT = "match /chat_memo/{document=**} {\n  allow read: if true;\n  allow write: if request.auth != null;\n}";

const ICONS = {
  panel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="M9 3v18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
  sun: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 21h14"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
  chevronLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>',
  flower: '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><use href="#icq-flower"></use></svg>'
};

/* ---------- 상태 ---------- */
const state = {
  rooms: [],
  roomsLoaded: false,
  loadError: null,
  activeRoomId: null,
  messagesByRoom: {},
  messagesReady: false,
  editor: false,
  authResolved: false
};

let theme = "light";
let sidebarCollapsed = false;
let currentSpeaker = "me";
const speakerByRoom = {};
let editingMsgId = null;
let editingRoomId = null;
let editingTitle = false;
let editingTitleDraft = "";
let sending = false;
let importingJson = false;
let toastTimer = null;
let modalCancel = null;
let unsubRooms = null;
let unsubMessages = null;
let subscribedRoomId = null;

const isTouch = window.matchMedia ? window.matchMedia("(hover: none)").matches : false;

// 아직 서버 시각이 확정되지 않은(serverTimestamp 대기 중) 메모의 임시 시각·순서
const pendingInfo = new Map();
let pendingSeq = 0;

const $ = (id) => document.getElementById(id);
const appEl = $("app");
const messagesEl = $("messages");
const inputEl = $("input");
const composerEl = $("composer");
const modalLayer = $("modalLayer");

/* ---------- 작은 도우미 ---------- */
function readStorage(key) {
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
function writeStorage(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* 저장 못 해도 화면은 동작 */ }
}
function removeStorage(key) {
  try { localStorage.removeItem(key); } catch (e) { /* 무시 */ }
}

function tsToDate(ts) {
  if (!ts) return null;
  if (typeof ts.toDate === "function") {
    try {
      const d = ts.toDate();
      return isNaN(d.getTime()) ? null : d;
    } catch (e) { return null; }
  }
  if (typeof ts === "object" && typeof ts.seconds === "number") {
    const d = new Date(ts.seconds * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(ts);
  return isNaN(d.getTime()) ? null : d;
}
function pendingFor(id) {
  let rec = pendingInfo.get(id);
  if (!rec) {
    rec = { date: new Date(), seq: ++pendingSeq };
    pendingInfo.set(id, rec);
  }
  return rec;
}
function messageDate(m) {
  return tsToDate(m.createdAt) || pendingFor(m.id).date;
}
function compareMessages(a, b) {
  const da = tsToDate(a.createdAt);
  const dbb = tsToDate(b.createdAt);
  if (da && dbb) {
    const diff = da.getTime() - dbb.getTime();
    if (diff !== 0) return diff;
  } else if (da && !dbb) {
    return -1;
  } else if (!da && dbb) {
    return 1;
  }
  const sa = pendingFor(a.id).seq;
  const sb = pendingFor(b.id).seq;
  if (!da && !dbb && sa !== sb) return sa - sb;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function labelsOf(room) {
  const labels = (room && room.labels) || {};
  const me = typeof labels.me === "string" && labels.me.trim() ? labels.me.trim() : DEFAULT_LABELS.me;
  const other = typeof labels.other === "string" && labels.other.trim() ? labels.other.trim() : DEFAULT_LABELS.other;
  return { me, other };
}
function roomsSorted() {
  return state.rooms.slice().sort((a, b) => {
    const ta = tsToDate(a.updatedAt) || tsToDate(a.createdAt);
    const tb = tsToDate(b.updatedAt) || tsToDate(b.createdAt);
    const va = ta ? ta.getTime() : Number.MAX_SAFE_INTEGER;
    const vb = tb ? tb.getTime() : Number.MAX_SAFE_INTEGER;
    if (va !== vb) return vb - va;
    return String(a.id).localeCompare(String(b.id));
  });
}
function activeRoom() {
  if (!state.activeRoomId) return null;
  return state.rooms.find((r) => r.id === state.activeRoomId) || null;
}
function messagesFor(roomId) {
  return state.messagesByRoom[roomId] || [];
}
function roomCount(room) {
  if (room.id === subscribedRoomId && state.messagesReady && state.messagesByRoom[room.id]) {
    return state.messagesByRoom[room.id].length;
  }
  const n = Number(room.messageCount);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}
function isMobile() { return window.matchMedia("(max-width: 760px)").matches; }
function canEdit() { return state.editor === true; }

/* ---------- 시간 표시 ---------- */
const pad2 = (n) => String(n).padStart(2, "0");
function formatShortTime(date) {
  if (!date) return "";
  const now = new Date();
  if (date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()) {
    return pad2(date.getHours()) + ":" + pad2(date.getMinutes());
  }
  if (date.getFullYear() === now.getFullYear()) return (date.getMonth() + 1) + "월 " + date.getDate() + "일";
  return date.getFullYear() + "." + (date.getMonth() + 1) + "." + date.getDate();
}
function formatDateChip(date) {
  return date.getFullYear() + "년 " + (date.getMonth() + 1) + "월 " + date.getDate() + "일";
}
function formatFullTime(date) {
  return date.getFullYear() + "년 " + (date.getMonth() + 1) + "월 " + date.getDate() + "일 " + pad2(date.getHours()) + ":" + pad2(date.getMinutes());
}
function dayKey(date) {
  return date.getFullYear() + "-" + date.getMonth() + "-" + date.getDate();
}

/* ---------- 오류 안내 ---------- */
function isPermissionDenied(error) {
  if (!error) return false;
  const code = String(error.code || "").toLowerCase();
  if (code === "permission-denied" || code === "firestore/permission-denied") return true;
  return /permission|insufficient/i.test(String(error.message || ""));
}

function showNotice(info) {
  $("noticeTitle").textContent = info.title || "";
  $("noticeBody").textContent = info.body || "";
  const codeEl = $("noticeCode");
  if (info.code) {
    codeEl.textContent = info.code;
    codeEl.hidden = false;
  } else {
    codeEl.textContent = "";
    codeEl.hidden = true;
  }
  $("noticeWrap").hidden = false;
}
function hideNotice() { $("noticeWrap").hidden = true; }

function handleLoadError(error) {
  console.error("chat_memo 불러오기 실패:", error);
  state.loadError = error;
  if (isPermissionDenied(error)) {
    showNotice({
      title: "메모 데이터에 접근할 수 없어요",
      body: "Firebase Firestore 보안 규칙에 chat_memo 컬렉션 규칙이 아직 게시되지 않았을 수 있어요. Firebase 콘솔 → Firestore Database → 규칙(Rules)에 아래 규칙을 추가하고 게시한 뒤 다시 시도해 주세요.",
      code: RULE_TEXT
    });
  } else {
    showNotice({
      title: "메모를 불러오지 못했어요",
      body: "네트워크 연결을 확인하거나 잠시 후 다시 시도해 주세요."
    });
  }
  updateSaveState();
}

function describeWriteError(error, fallback) {
  if (isPermissionDenied(error)) {
    showNotice({
      title: "저장할 수 없어요 — 쓰기 권한이 없어요",
      body: "로그인 상태인지, Firebase Firestore 규칙에 chat_memo 쓰기 규칙이 게시됐는지 확인해 주세요. Firebase 콘솔 → Firestore Database → 규칙(Rules)에 아래 규칙을 추가하고 게시해 주세요.",
      code: RULE_TEXT
    });
    return "쓰기 권한이 없어요. Firestore 규칙을 확인해 주세요";
  }
  if (error && error.code === "unavailable") return "네트워크 연결을 확인해 주세요";
  return fallback || (error && error.message) || "요청에 실패했어요";
}

/* ---------- Firestore 실시간 구독 ---------- */
function startRoomsListener() {
  if (unsubRooms) return;
  const roomsRef = collection(db, ROOMS_COLLECTION);
  unsubRooms = onSnapshot(roomsRef, (snap) => {
    state.roomsLoaded = true;
    state.loadError = null;
    state.rooms = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    ensureActiveRoom();
    render();
    subscribeActiveMessages();
  }, (error) => {
    state.roomsLoaded = true;
    handleLoadError(error);
    render();
  });
}

function ensureActiveRoom() {
  const sorted = roomsSorted();
  let candidate = state.activeRoomId || readStorage(ACTIVE_ROOM_KEY);
  if (candidate && sorted.some((r) => r.id === candidate)) {
    state.activeRoomId = candidate;
  } else {
    state.activeRoomId = sorted.length ? sorted[0].id : null;
  }
  if (state.activeRoomId) writeStorage(ACTIVE_ROOM_KEY, state.activeRoomId);
  else removeStorage(ACTIVE_ROOM_KEY);
}

function subscribeActiveMessages() {
  const roomId = state.activeRoomId;
  if (subscribedRoomId === roomId && (unsubMessages || !roomId)) return;
  if (unsubMessages) { unsubMessages(); unsubMessages = null; }
  subscribedRoomId = roomId;
  state.messagesReady = roomId ? !!state.messagesByRoom[roomId] : false;
  if (!roomId) { render(); return; }
  const msgsRef = collection(db, ROOMS_COLLECTION, roomId, "messages");
  unsubMessages = onSnapshot(msgsRef, (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    list.sort(compareMessages);
    state.messagesByRoom[roomId] = list;
    if (state.activeRoomId === roomId) {
      state.messagesReady = true;
      render({ scroll: "bottom" });
    }
  }, (error) => {
    if (state.activeRoomId === roomId) {
      state.messagesReady = true;
      handleLoadError(error);
      render();
    }
  });
}

/* ---------- 토스트 ---------- */
function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1900);
}

/* ---------- 테마 / 사이드바 ---------- */
function updateThemeButton() {
  const btn = $("themeBtn");
  btn.innerHTML = theme === "dark" ? ICONS.sun : ICONS.moon;
  btn.title = theme === "dark" ? "라이트 모드로" : "다크 모드로";
}
function applyTheme() {
  document.documentElement.dataset.theme = theme;
  updateThemeButton();
}
function toggleTheme() {
  theme = theme === "dark" ? "light" : "dark";
  applyTheme();
  writeStorage(THEME_KEY, theme);
}
function applySidebar() {
  appEl.classList.toggle("collapsed", !!sidebarCollapsed);
}
function setSidebarCollapsed(value, opts) {
  opts = opts || {};
  sidebarCollapsed = !!value;
  applySidebar();
  if (opts.persist !== false) writeStorage(SIDEBAR_KEY, String(sidebarCollapsed));
}

function updateSaveState() {
  const foot = $("saveFoot");
  const label = $("saveState");
  foot.classList.toggle("error", !!state.loadError);
  if (!state.roomsLoaded) label.textContent = "불러오는 중…";
  else if (state.loadError) label.textContent = isPermissionDenied(state.loadError) ? "읽기 권한 필요" : "연결 오류";
  else if (!state.authResolved) label.textContent = "불러오는 중…";
  else if (state.editor) label.textContent = "자동 저장됨";
  else label.textContent = "읽기 전용";
}

/* ---------- 인증 ---------- */
function handleAuth(user) {
  const nextEditor = !!user;
  state.authResolved = true;
  state.editor = nextEditor;
  document.body.classList.remove("auth-pending");
  document.body.classList.toggle("editor", nextEditor);
  document.body.classList.toggle("visitor", !nextEditor);
  if (!nextEditor) {
    editingMsgId = null;
    editingRoomId = null;
    editingTitle = false;
    if (!modalLayer.hidden) { modalCancel = null; closeModal(); }
  }
  render({ scroll: "bottom" });
  if (nextEditor && activeRoom() && !isMobile()) focusInput();
}

/* ---------- 렌더링 ---------- */
function render(opts) {
  opts = opts || {};
  renderSidebar();
  renderHeader();
  renderMessages(opts);
  renderComposer();
  updateSendDisabled();
  updateSaveState();
}

function renderSidebar() {
  const list = $("roomList");
  list.textContent = "";
  if (!state.roomsLoaded) {
    appendRoomEmpty(list, "불러오는 중…");
    return;
  }
  if (state.loadError) {
    appendRoomEmpty(list, "방 목록을 불러오지 못했어요");
    return;
  }
  const rooms = roomsSorted();
  if (!rooms.length) {
    appendRoomEmpty(list, state.editor ? "아직 메모 방이 없어요.\n위의 ‘새 메모’로 시작해 보세요." : "아직 메모 방이 없어요.");
    return;
  }
  for (const room of rooms) {
    const item = document.createElement("div");
    item.className = "room-item" + (room.id === state.activeRoomId ? " active" : "");
    item.dataset.id = room.id;
    item.setAttribute("role", "button");
    item.tabIndex = 0;
    const flower = document.createElement("span");
    flower.className = "room-flower";
    flower.setAttribute("aria-hidden", "true");
    flower.innerHTML = ICONS.flower;
    item.appendChild(flower);
    if (canEdit() && editingRoomId === room.id) {
      const input = document.createElement("input");
      input.className = "room-rename";
      input.value = room.name;
      input.maxLength = MAX_NAME_LEN;
      input.setAttribute("aria-label", "방 이름");
      input.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter") { e.preventDefault(); commitRoomRename(room.id, input.value); }
        else if (e.key === "Escape") { e.preventDefault(); editingRoomId = null; renderSidebar(); }
      });
      input.addEventListener("blur", () => { if (editingRoomId === room.id) commitRoomRename(room.id, input.value); });
      item.appendChild(input);
      list.appendChild(item);
      input.focus();
      input.select();
      continue;
    }
    const main = document.createElement("div");
    main.className = "room-item-main";
    const name = document.createElement("div");
    name.className = "room-name";
    name.textContent = room.name;
    name.title = room.name;
    const sub = document.createElement("div");
    sub.className = "room-sub";
    const d = tsToDate(room.updatedAt) || tsToDate(room.createdAt);
    const t = formatShortTime(d);
    sub.textContent = "메시지 " + roomCount(room) + (t ? " · " + t : "");
    main.append(name, sub);

    item.append(main);
    if (canEdit()) {
      const tools = document.createElement("div");
      tools.className = "room-tools";
      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.className = "mini-btn";
      renameBtn.title = "이름 바꾸기";
      renameBtn.setAttribute("aria-label", "방 이름 바꾸기");
      renameBtn.innerHTML = ICONS.edit;
      renameBtn.addEventListener("click", (e) => { e.stopPropagation(); editingRoomId = room.id; renderSidebar(); });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "mini-btn danger";
      delBtn.title = "방 삭제";
      delBtn.setAttribute("aria-label", "방 삭제");
      delBtn.innerHTML = ICONS.trash;
      delBtn.addEventListener("click", (e) => { e.stopPropagation(); askDeleteRoom(room); });
      tools.append(renameBtn, delBtn);
      item.append(tools);
    }

    item.addEventListener("click", () => selectRoom(room.id));
    item.addEventListener("keydown", (e) => {
      if (e.target !== item) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectRoom(room.id); }
    });
    list.appendChild(item);
  }
}

function appendRoomEmpty(list, text) {
  const empty = document.createElement("div");
  empty.className = "room-empty";
  empty.textContent = text;
  list.appendChild(empty);
}

function renderHeader() {
  const room = activeRoom();
  const titleEl = $("roomTitle");
  titleEl.textContent = "";
  if (!room) {
    $("roomMeta").textContent = "";
    return;
  }
  if (canEdit() && editingTitle) {
    const input = document.createElement("input");
    input.className = "room-title-input";
    input.value = editingTitleDraft;
    input.maxLength = MAX_NAME_LEN;
    input.setAttribute("aria-label", "방 이름");
    input.addEventListener("input", () => { editingTitleDraft = input.value; });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") { e.preventDefault(); commitTitle(); }
      else if (e.key === "Escape") { e.preventDefault(); editingTitle = false; renderHeader(); focusInput(); }
    });
    input.addEventListener("blur", () => { if (editingTitle) commitTitle(); });
    titleEl.appendChild(input);
    input.focus();
    input.select();
  } else {
    titleEl.textContent = room.name;
    titleEl.title = canEdit() ? "클릭해서 이름 바꾸기" : room.name;
  }
  const labels = labelsOf(room);
  $("roomMeta").textContent = "메시지 " + roomCount(room) + "개 · 화자 " + labels.me + " / " + labels.other;
}

function appendEmpty(title, opts) {
  opts = opts || {};
  const wrap = $("messagesInner");
  const empty = document.createElement("div");
  empty.className = "empty-state";
  const titleEl = document.createElement("div");
  titleEl.className = "empty-title";
  titleEl.textContent = title;
  empty.appendChild(titleEl);
  if (opts.note) {
    const note = document.createElement("div");
    note.className = "empty-note";
    note.textContent = opts.note;
    empty.appendChild(note);
  }
  if (opts.keys) {
    const keys = document.createElement("div");
    keys.className = "empty-keys";
    keys.innerHTML = "<span><kbd>Tab</kbd> 화자 전환</span><span><kbd>Enter</kbd> 전송</span><span><kbd>Shift</kbd>+<kbd>Enter</kbd> 줄바꿈</span>";
    empty.appendChild(keys);
  }
  if (opts.action) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "solid-btn";
    btn.textContent = opts.action.label;
    btn.addEventListener("click", opts.action.fn);
    empty.appendChild(btn);
  }
  wrap.appendChild(empty);
}

function renderMessages(opts) {
  opts = opts || {};
  const room = activeRoom();
  const wrap = $("messagesInner");
  const prevTop = messagesEl.scrollTop;
  wrap.textContent = "";

  if (!room) {
    if (!state.roomsLoaded) { appendEmpty("불러오는 중…"); return; }
    if (state.loadError) { appendEmpty("메모를 불러오지 못했어요"); return; }
    if (state.editor) {
      appendEmpty("아직 메모 방이 없어요", { action: { label: "첫 메모 만들기", fn: createRoom }, keys: true });
    } else {
      appendEmpty("아직 메모 방이 없어요", { note: "로그인한 뒤 새 메모 방을 만들 수 있어요." });
    }
    return;
  }

  if (!state.messagesReady) {
    appendEmpty("불러오는 중…");
    return;
  }

  const messages = messagesFor(room.id);
  if (messages.length === 0) {
    if (state.editor) {
      appendEmpty("아직 메모가 없어요", { keys: true });
    } else {
      appendEmpty("아직 메모가 없어요", { note: "로그인한 뒤 메모를 남길 수 있어요." });
    }
    return;
  }

  const labels = labelsOf(room);
  let prevSpeaker = null;
  let prevDay = null;
  for (const m of messages) {
    const d = messageDate(m);
    const dk = dayKey(d);
    if (dk !== prevDay) {
      const chip = document.createElement("div");
      chip.className = "date-chip";
      chip.textContent = formatDateChip(d);
      wrap.appendChild(chip);
      prevDay = dk;
      prevSpeaker = null;
    }
    const groupStart = m.speaker !== prevSpeaker;
    prevSpeaker = m.speaker;
    const el = buildMessageEl(room, m, groupStart, labels, d);
    wrap.appendChild(el);
    if (el._editFocus) el._editFocus();
  }

  if (opts.scroll === "bottom") {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  } else {
    messagesEl.scrollTop = prevTop;
  }
}

function buildMessageEl(room, m, groupStart, labels, date) {
  const isMe = m.speaker === "me";
  const label = isMe ? labels.me : labels.other;
  const msg = document.createElement("div");
  msg.className = "msg " + (isMe ? "me" : "other") + (groupStart ? " group-start" : "");
  msg.dataset.id = m.id;
  const inner = document.createElement("div");
  inner.className = "msg-inner";

  if (canEdit() && editingMsgId === m.id) {
    msg.classList.add("editing");
    const lbl = document.createElement("div");
    lbl.className = "msg-label";
    lbl.textContent = label;
    const bubble = document.createElement("div");
    bubble.className = "bubble editing";
    const ta = document.createElement("textarea");
    ta.className = "edit-input";
    ta.value = m.text;
    ta.rows = 1;
    ta.setAttribute("aria-label", "메모 수정");
    const autoGrow = () => {
      ta.style.height = "auto";
      ta.style.height = Math.min(Math.max(ta.scrollHeight, 26), 220) + "px";
    };
    ta.addEventListener("input", autoGrow);
    ta.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter" && !e.shiftKey && !e.altKey) { e.preventDefault(); saveEdit(room, m, ta.value); }
      else if (e.key === "Escape") { e.preventDefault(); editingMsgId = null; renderMessages(); focusInput(); }
    });
    const bar = document.createElement("div");
    bar.className = "edit-bar";
    const hint = document.createElement("span");
    hint.className = "edit-hint";
    hint.textContent = "Enter 저장 · Esc 취소";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "edit-btn";
    cancel.textContent = "취소";
    cancel.addEventListener("click", () => { editingMsgId = null; renderMessages(); focusInput(); });
    const save = document.createElement("button");
    save.type = "button";
    save.className = "edit-btn primary";
    save.textContent = "저장";
    save.addEventListener("click", () => saveEdit(room, m, ta.value));
    bar.append(hint, cancel, save);
    bubble.append(ta, bar);
    if (groupStart) inner.appendChild(lbl);
    inner.appendChild(bubble);
    msg.appendChild(inner);
    msg._editFocus = () => {
      ta.focus();
      try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (err) { /* 무시 */ }
      autoGrow();
    };
    return msg;
  }

  if (groupStart) {
    const lbl = document.createElement("div");
    lbl.className = "msg-label";
    lbl.textContent = label;
    inner.appendChild(lbl);
  }
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.title = formatFullTime(date);
  const text = document.createElement("div");
  text.className = "bubble-text";
  text.textContent = m.text;
  bubble.appendChild(text);

  const actions = document.createElement("div");
  actions.className = "msg-actions";
  const actionsInner = document.createElement("div");
  actionsInner.className = "msg-actions-inner";
  const mkAct = (textLabel, cls, fn, title) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "act" + (cls ? " " + cls : "");
    b.textContent = textLabel;
    if (title) b.title = title;
    b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
    return b;
  };
  if (canEdit()) {
    actionsInner.append(
      mkAct("편집", "", () => { editingMsgId = m.id; renderMessages(); }),
      mkAct("반대로", "", () => flipMessage(room.id, m.id), "화자 바꾸기"),
      mkAct("복사", "", () => copyMessageText(m.text)),
      mkAct("삭제", "danger", () => askDeleteMessage(room, m))
    );
  } else {
    actionsInner.append(mkAct("복사", "", () => copyMessageText(m.text)));
  }
  actions.appendChild(actionsInner);
  inner.append(bubble, actions);
  msg.appendChild(inner);

  if (isTouch) {
    bubble.addEventListener("click", () => {
      document.querySelectorAll(".msg.show-actions").forEach((x) => { if (x !== msg) x.classList.remove("show-actions"); });
      msg.classList.toggle("show-actions");
    });
  }
  return msg;
}

function renderComposer() {
  const room = activeRoom();
  const spkMe = $("spkMe");
  const spkOther = $("spkOther");
  const sendBtn = $("sendBtn");
  if (!room) {
    composerEl.dataset.speaker = currentSpeaker;
    spkMe.textContent = DEFAULT_LABELS.me;
    spkOther.textContent = DEFAULT_LABELS.other;
    spkMe.setAttribute("aria-selected", String(currentSpeaker === "me"));
    spkOther.setAttribute("aria-selected", String(currentSpeaker === "other"));
    inputEl.placeholder = "메모…";
    sendBtn.textContent = "전송";
    sendBtn.classList.toggle("other", currentSpeaker === "other");
    return;
  }
  const labels = labelsOf(room);
  const meLabel = labels.me;
  const otherLabel = labels.other;
  composerEl.dataset.speaker = currentSpeaker;
  spkMe.textContent = meLabel;
  spkOther.textContent = otherLabel;
  spkMe.setAttribute("aria-selected", String(currentSpeaker === "me"));
  spkOther.setAttribute("aria-selected", String(currentSpeaker === "other"));
  if (currentSpeaker === "me") {
    inputEl.placeholder = meLabel + josaRo(meLabel) + " 메모…";
  } else {
    const shown = (otherLabel === "반문") ? "반문(상대방)" : otherLabel;
    inputEl.placeholder = shown + josaRo(shown) + " 메모…";
  }
  sendBtn.textContent = currentSpeaker === "me"
    ? (meLabel + josaRo(meLabel) + " 전송")
    : (otherLabel + josaRo(otherLabel) + " 전송");
  sendBtn.classList.toggle("other", currentSpeaker === "other");
}

// 받침 유무에 따라 '로' / '으로'를 고른다. (나→나로, 반문→반문으로, 작가→작가로)
function josaRo(word) {
  if (!word) return "로";
  for (let i = word.length - 1; i >= 0; i--) {
    const code = word.charCodeAt(i);
    if (code >= 0xAC00 && code <= 0xD7A3) {
      return ((code - 0xAC00) % 28) !== 0 ? "으로" : "로";
    }
  }
  return "로";
}

function updateSendDisabled() {
  $("sendBtn").disabled = sending || inputEl.value.trim().length === 0;
}

/* ---------- 입력 / 전송 ---------- */
function focusInput() {
  try { inputEl.focus({ preventScroll: true }); } catch (e) { inputEl.focus(); }
}
function autoResizeInput() {
  inputEl.style.height = "auto";
  const h = Math.min(Math.max(inputEl.scrollHeight, 34), 220);
  inputEl.style.height = h + "px";
  inputEl.style.overflowY = inputEl.scrollHeight > 220 ? "auto" : "hidden";
}
function setSpeaker(sp) {
  if (sp !== "me" && sp !== "other") return;
  if (sp !== currentSpeaker) {
    currentSpeaker = sp;
    const room = activeRoom();
    if (room) speakerByRoom[room.id] = sp;
  }
  renderComposer();
  updateSendDisabled();
  focusInput();
}
function toggleSpeaker() { setSpeaker(currentSpeaker === "me" ? "other" : "me"); }

async function sendMessage() {
  if (!canEdit() || sending) return;
  const room = activeRoom();
  if (!room) return;
  const text = inputEl.value.trim();
  if (!text) return;
  if (text.length > MAX_MESSAGE_LEN) { showToast("메모가 너무 길어요 (10만 자 이하)"); return; }
  const roomId = room.id;
  const speaker = currentSpeaker;
  sending = true;
  updateSendDisabled();
  inputEl.value = "";
  autoResizeInput();
  try {
    const batch = writeBatch(db);
    const msgRef = doc(collection(db, ROOMS_COLLECTION, roomId, "messages"));
    batch.set(msgRef, { speaker, text, createdAt: serverTimestamp() });
    batch.update(doc(db, ROOMS_COLLECTION, roomId), { updatedAt: serverTimestamp(), messageCount: increment(1) });
    await batch.commit();
  } catch (error) {
    console.error("메시지 전송 실패:", error);
    if (state.activeRoomId === roomId && !inputEl.value.trim()) {
      inputEl.value = text;
      autoResizeInput();
    }
    showToast(describeWriteError(error, "전송에 실패했어요"));
  } finally {
    sending = false;
    updateSendDisabled();
    if (canEdit() && activeRoom()) focusInput();
  }
}

/* ---------- 방 관리 ---------- */
function switchToRoom(id, opts) {
  opts = opts || {};
  editingMsgId = null;
  editingTitle = false;
  editingRoomId = null;
  state.activeRoomId = id || null;
  if (state.activeRoomId) writeStorage(ACTIVE_ROOM_KEY, state.activeRoomId);
  else removeStorage(ACTIVE_ROOM_KEY);
  currentSpeaker = (state.activeRoomId && speakerByRoom[state.activeRoomId]) || "me";
  inputEl.value = "";
  autoResizeInput();
  if (opts.closeDrawer && isMobile()) setSidebarCollapsed(true);
  subscribeActiveMessages();
  render({ scroll: "bottom" });
  if (canEdit() && state.activeRoomId) focusInput();
}

async function createRoom() {
  if (!canEdit()) return;
  const existing = new Set(state.rooms.map((r) => r.name));
  let name = "새 메모";
  let n = 2;
  while (existing.has(name)) { name = "새 메모 " + n; n += 1; }
  const ref = doc(collection(db, ROOMS_COLLECTION));
  const room = { id: ref.id, name, labels: { ...DEFAULT_LABELS }, messageCount: 0, createdAt: null, updatedAt: null };
  // 화면에 먼저 반영하고, 실패하면 되돌린다.
  state.rooms = [room, ...state.rooms];
  state.messagesByRoom[ref.id] = [];
  switchToRoom(ref.id, { closeDrawer: true });
  try {
    await setDoc(ref, {
      name,
      labels: { ...DEFAULT_LABELS },
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    focusInput();
  } catch (error) {
    console.error("방 만들기 실패:", error);
    state.rooms = state.rooms.filter((r) => r.id !== ref.id);
    delete state.messagesByRoom[ref.id];
    ensureActiveRoom();
    subscribeActiveMessages();
    render({ scroll: "bottom" });
    showToast(describeWriteError(error, "방을 만들지 못했어요"));
  }
}

function selectRoom(id) {
  if (id === state.activeRoomId) {
    if (isMobile() && !sidebarCollapsed) setSidebarCollapsed(true);
    return;
  }
  const prev = activeRoom();
  if (prev) speakerByRoom[prev.id] = currentSpeaker;
  switchToRoom(id, { closeDrawer: true });
}

async function commitRoomRename(id, value) {
  if (editingRoomId !== id) return;
  editingRoomId = null;
  if (!canEdit()) { renderSidebar(); return; }
  const name = (value || "").trim().slice(0, MAX_NAME_LEN);
  const room = state.rooms.find((r) => r.id === id);
  if (!name || !room || name === room.name) { renderSidebar(); return; }
  renderSidebar();
  try {
    await updateDoc(doc(db, ROOMS_COLLECTION, id), { name, updatedAt: serverTimestamp() });
  } catch (error) {
    showToast(describeWriteError(error, "이름을 바꾸지 못했어요"));
    renderSidebar();
  }
}

function beginTitleEdit() {
  const room = activeRoom();
  if (!canEdit() || !room || editingTitle) return;
  editingTitle = true;
  editingTitleDraft = room.name;
  renderHeader();
}
async function commitTitle() {
  if (!editingTitle) return;
  editingTitle = false;
  const room = activeRoom();
  if (!room) { renderHeader(); return; }
  if (!canEdit()) { renderHeader(); return; }
  const name = (editingTitleDraft || "").trim().slice(0, MAX_NAME_LEN);
  if (!name || name === room.name) { renderHeader(); focusInput(); return; }
  renderHeader();
  try {
    await updateDoc(doc(db, ROOMS_COLLECTION, room.id), { name, updatedAt: serverTimestamp() });
    focusInput();
  } catch (error) {
    showToast(describeWriteError(error, "이름을 바꾸지 못했어요"));
    renderHeader();
  }
}

async function askDeleteRoom(room) {
  if (!canEdit()) return;
  const n = roomCount(room);
  const ok = await confirmDialog(
    "방 삭제",
    "‘" + room.name + "’ 방과 메모 " + n + "개가 모두 지워져요. 되돌릴 수 없어요.",
    "삭제"
  );
  if (!ok) return;
  try {
    const snap = await getDocs(collection(db, ROOMS_COLLECTION, room.id, "messages"));
    const ids = snap.docs.map((d) => d.id);
    for (let i = 0; i < ids.length; i += 400) {
      const batch = writeBatch(db);
      for (const id of ids.slice(i, i + 400)) {
        batch.delete(doc(db, ROOMS_COLLECTION, room.id, "messages", id));
      }
      await batch.commit();
    }
    await deleteDoc(doc(db, ROOMS_COLLECTION, room.id));
    const wasActive = room.id === state.activeRoomId;
    state.rooms = state.rooms.filter((r) => r.id !== room.id);
    delete state.messagesByRoom[room.id];
    if (wasActive) {
      editingMsgId = null;
      editingTitle = false;
      inputEl.value = "";
      autoResizeInput();
    }
    ensureActiveRoom();
    subscribeActiveMessages();
    render({ scroll: "bottom" });
    showToast("방을 지웠어요");
  } catch (error) {
    showToast(describeWriteError(error, "방을 지우지 못했어요"));
  }
}

/* ---------- 메시지 편집 / 삭제 / 화자 뒤집기 ---------- */
async function saveEdit(room, m, value) {
  if (editingMsgId !== m.id) return;
  if (!canEdit()) { editingMsgId = null; renderMessages(); return; }
  const text = (value || "").trim();
  if (!text) { showToast("내용을 입력해 주세요"); return; }
  if (text.length > MAX_MESSAGE_LEN) { showToast("메모가 너무 길어요 (10만 자 이하)"); return; }
  if (text === m.text) { editingMsgId = null; renderMessages(); focusInput(); return; }
  editingMsgId = null;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, ROOMS_COLLECTION, room.id, "messages", m.id), { text });
    batch.update(doc(db, ROOMS_COLLECTION, room.id), { updatedAt: serverTimestamp() });
    await batch.commit();
    render();
    focusInput();
  } catch (error) {
    showToast(describeWriteError(error, "수정하지 못했어요"));
    render();
  }
}

async function flipMessage(roomId, msgId) {
  if (!canEdit()) return;
  const room = state.rooms.find((r) => r.id === roomId);
  const m = messagesFor(roomId).find((x) => x.id === msgId);
  if (!room || !m) return;
  const next = m.speaker === "me" ? "other" : "me";
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, ROOMS_COLLECTION, roomId, "messages", msgId), { speaker: next });
    batch.update(doc(db, ROOMS_COLLECTION, roomId), { updatedAt: serverTimestamp() });
    await batch.commit();
    const labels = labelsOf(room);
    showToast((next === "me" ? labels.me : labels.other) + " 쪽으로 바꿨어요");
  } catch (error) {
    showToast(describeWriteError(error, "화자를 바꾸지 못했어요"));
  }
}

async function askDeleteMessage(room, m) {
  if (!canEdit()) return;
  const ok = await confirmDialog("메시지 삭제", "이 메모를 지울까요? 되돌릴 수 없어요.", "삭제");
  if (!ok) return;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, ROOMS_COLLECTION, room.id, "messages", m.id));
    batch.update(doc(db, ROOMS_COLLECTION, room.id), { updatedAt: serverTimestamp(), messageCount: increment(-1) });
    await batch.commit();
    if (editingMsgId === m.id) editingMsgId = null;
    render();
    showToast("메시지를 지웠어요");
  } catch (error) {
    showToast(describeWriteError(error, "지우지 못했어요"));
  }
}

/* ---------- 복사 / 내보내기 ---------- */
function writeClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.top = "0";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (ok) resolve(); else reject(new Error("copy failed"));
    } catch (err) { reject(err); }
  });
}
async function copyMessageText(text) {
  try { await writeClipboard(text); showToast("메시지를 복사했어요"); }
  catch (e) { showToast("복사에 실패했어요"); }
}

function roomMarkdown(room, messages) {
  const labels = labelsOf(room);
  const lines = ["# " + room.name, ""];
  for (const m of messages) {
    const label = m.speaker === "me" ? labels.me : labels.other;
    lines.push("**" + label + "**");
    lines.push(m.text || "");
    lines.push("");
  }
  return lines.join("\n").replace(/\s+$/, "") + "\n";
}

async function loadMessagesForExport(roomId) {
  if (roomId === subscribedRoomId && state.messagesReady && state.messagesByRoom[roomId]) {
    return messagesFor(roomId);
  }
  const snap = await getDocs(collection(db, ROOMS_COLLECTION, roomId, "messages"));
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  list.sort(compareMessages);
  return list;
}

async function copyMarkdown() {
  const room = activeRoom();
  if (!room) return;
  try {
    const messages = await loadMessagesForExport(room.id);
    await writeClipboard(roomMarkdown(room, messages));
    showToast("마크다운으로 복사했어요");
  } catch (e) {
    if (isPermissionDenied(e)) handleLoadError(e);
    else showToast("복사에 실패했어요");
  }
}
function safeFileName(name) {
  const cleaned = (name || "메모")
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || "메모";
}
async function exportMarkdown() {
  const room = activeRoom();
  if (!room) return;
  try {
    const messages = await loadMessagesForExport(room.id);
    const text = roomMarkdown(room, messages);
    const blob = new Blob([text], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = safeFileName(room.name) + ".md";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(".md 파일로 저장했어요");
  } catch (e) {
    if (isPermissionDenied(e)) handleLoadError(e);
    else showToast("저장에 실패했어요");
  }
}

/* ---------- JSON 불러오기 (chat_memo_data.json) ---------- */
function importDate(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === "object") {
    if (typeof value.toDate === "function") {
      try {
        const d = value.toDate();
        return isNaN(d.getTime()) ? null : d;
      } catch (e) { return null; }
    }
    if (typeof value.seconds === "number") {
      const d = new Date(value.seconds * 1000);
      return isNaN(d.getTime()) ? null : d;
    }
    return null;
  }
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

function importDocId(value) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const id = String(value).trim();
  if (!id || id === "." || id === ".." || id.includes("/") || id.length > 1500) return "";
  return id;
}

// 파일 내용을 Firestore에 쓸 문서 목록으로 바꾼다. 원본 id를 그대로 써서 다시 불러와도 같은 문서를 덮어쓴다.
function buildImportPlan(payload) {
  const roomsIn = payload && Array.isArray(payload.rooms) ? payload.rooms : null;
  if (!roomsIn) return null;
  const plans = [];
  const seenRoomIds = new Set();
  let skippedRooms = 0;
  let skippedMessages = 0;
  for (const rawRoom of roomsIn) {
    if (!rawRoom || typeof rawRoom !== "object") { skippedRooms += 1; continue; }
    const roomId = importDocId(rawRoom.id);
    if (!roomId || seenRoomIds.has(roomId)) { skippedRooms += 1; continue; }
    seenRoomIds.add(roomId);

    const lbl = labelsOf({ labels: rawRoom.labels });
    const labels = {
      me: lbl.me.slice(0, MAX_LABEL_LEN) || DEFAULT_LABELS.me,
      other: lbl.other.slice(0, MAX_LABEL_LEN) || DEFAULT_LABELS.other
    };
    const name = ((typeof rawRoom.name === "string" ? rawRoom.name.trim() : "") || "새 메모").slice(0, MAX_NAME_LEN);

    const rawMessages = Array.isArray(rawRoom.messages) ? rawRoom.messages : [];
    const seenMsgIds = new Set();
    const messages = [];
    let lastDate = importDate(rawRoom.created_at);
    for (const rawMsg of rawMessages) {
      if (!rawMsg || typeof rawMsg !== "object") { skippedMessages += 1; continue; }
      const msgId = importDocId(rawMsg.id);
      if (!msgId || seenMsgIds.has(msgId)) { skippedMessages += 1; continue; }
      seenMsgIds.add(msgId);
      const text = typeof rawMsg.text === "string" ? rawMsg.text : String(rawMsg.text == null ? "" : rawMsg.text);
      const speaker = rawMsg.speaker === "me" ? "me" : "other";
      const date = importDate(rawMsg.created_at) || lastDate || new Date();
      lastDate = date;
      messages.push({
        id: msgId,
        doc: {
          speaker,
          text: text.slice(0, MAX_MESSAGE_LEN),
          createdAt: Timestamp.fromDate(date)
        },
        date
      });
    }

    const firstDate = messages.length ? messages[0].date : null;
    const lastMsgDate = messages.length ? messages[messages.length - 1].date : null;
    const createdAt = importDate(rawRoom.created_at) || firstDate || lastDate || new Date();
    const updatedAt = importDate(rawRoom.updated_at) || lastMsgDate || createdAt;

    plans.push({
      id: roomId,
      doc: {
        name,
        labels,
        messageCount: messages.length,
        createdAt: Timestamp.fromDate(createdAt),
        updatedAt: Timestamp.fromDate(updatedAt)
      },
      messages
    });
  }
  return { plans, skippedRooms, skippedMessages };
}

async function importJsonFile(file) {
  if (!canEdit() || importingJson || !file) return;
  importingJson = true;
  const btn = $("importJsonBtn");
  btn.disabled = true;
  try {
    let payload;
    try {
      payload = JSON.parse(await file.text());
    } catch (e) {
      showToast("JSON 파일을 읽지 못했어요");
      return;
    }
    const built = buildImportPlan(payload);
    if (!built) { showToast("chat_memo JSON 형식이 아니에요"); return; }
    const plans = built.plans;
    if (!plans.length) { showToast("불러올 방이 없어요"); return; }
    const totalMsgs = plans.reduce((n, p) => n + p.messages.length, 0);
    let doneMsgs = 0;
    if (totalMsgs > 20) showToast("JSON 불러오는 중… (0/" + totalMsgs + ")");
    for (const plan of plans) {
      await setDoc(doc(db, ROOMS_COLLECTION, plan.id), plan.doc);
      for (const m of plan.messages) {
        await setDoc(doc(db, ROOMS_COLLECTION, plan.id, "messages", m.id), m.doc);
        doneMsgs += 1;
        if (totalMsgs > 20 && doneMsgs % 5 === 0 && doneMsgs < totalMsgs) {
          showToast("JSON 불러오는 중… (" + doneMsgs + "/" + totalMsgs + ")");
        }
      }
    }
    switchToRoom(plans[0].id, { closeDrawer: true });
    let msg = "방 " + plans.length + "개, 메시지 " + doneMsgs + "개 불러왔어요";
    if (built.skippedRooms || built.skippedMessages) msg += " (건너뜀 " + (built.skippedRooms + built.skippedMessages) + ")";
    showToast(msg);
  } catch (error) {
    console.error("JSON 불러오기 실패:", error);
    showToast(describeWriteError(error, "JSON을 불러오지 못했어요"));
  } finally {
    importingJson = false;
    btn.disabled = false;
    const input = $("importJsonInput");
    if (input) input.value = "";
  }
}

/* ---------- 모달 ---------- */
function openModal(contentEl) {
  modalLayer.textContent = "";
  const box = document.createElement("div");
  box.className = "modal";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.appendChild(contentEl);
  modalLayer.appendChild(box);
  modalLayer.hidden = false;
}
function closeModal() {
  modalLayer.hidden = true;
  modalLayer.textContent = "";
}
function confirmDialog(title, body, confirmLabel) {
  return new Promise((resolve) => {
    const frag = document.createElement("div");
    const h = document.createElement("h3"); h.textContent = title;
    const p = document.createElement("p"); p.textContent = body;
    const actions = document.createElement("div"); actions.className = "modal-actions";
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "btn"; cancel.textContent = "취소";
    const ok = document.createElement("button"); ok.type = "button"; ok.className = "btn danger"; ok.textContent = confirmLabel || "확인";
    actions.append(cancel, ok);
    frag.append(h, p, actions);
    openModal(frag);
    const finish = (val) => { modalCancel = null; closeModal(); resolve(val); };
    modalCancel = () => finish(false);
    cancel.addEventListener("click", () => finish(false));
    ok.addEventListener("click", () => finish(true));
    setTimeout(() => cancel.focus(), 30);
  });
}
function openLabelsModal() {
  if (!canEdit()) return;
  const room = activeRoom();
  if (!room) return;
  const labels = labelsOf(room);
  const frag = document.createElement("div");
  const h = document.createElement("h3"); h.textContent = "화자 이름";
  const p = document.createElement("p"); p.textContent = "이 방에서 오른쪽·왼쪽 말풍선에 쓰는 두 화자의 이름이에요.";
  const l1 = document.createElement("label"); l1.textContent = "오른쪽 말풍선 (나)"; l1.htmlFor = "labelMeInput";
  const i1 = document.createElement("input"); i1.type = "text"; i1.id = "labelMeInput"; i1.value = labels.me; i1.maxLength = MAX_LABEL_LEN; i1.placeholder = "나";
  const l2 = document.createElement("label"); l2.textContent = "왼쪽 말풍선 (반문·상대방)"; l2.htmlFor = "labelOtherInput";
  const i2 = document.createElement("input"); i2.type = "text"; i2.id = "labelOtherInput"; i2.value = labels.other; i2.maxLength = MAX_LABEL_LEN; i2.placeholder = "반문";
  const actions = document.createElement("div"); actions.className = "modal-actions";
  const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "btn"; cancel.textContent = "취소";
  const ok = document.createElement("button"); ok.type = "button"; ok.className = "btn primary"; ok.textContent = "저장";
  const submit = async () => {
    const me = i1.value.trim().slice(0, MAX_LABEL_LEN) || DEFAULT_LABELS.me;
    const other = i2.value.trim().slice(0, MAX_LABEL_LEN) || DEFAULT_LABELS.other;
    modalCancel = null;
    closeModal();
    if (!canEdit()) return;
    try {
      await updateDoc(doc(db, ROOMS_COLLECTION, room.id), { labels: { me, other }, updatedAt: serverTimestamp() });
      render();
      showToast("화자 이름을 바꿨어요");
    } catch (e) {
      showToast(describeWriteError(e, "저장하지 못했어요"));
    }
    focusInput();
  };
  ok.addEventListener("click", submit);
  cancel.addEventListener("click", () => { modalCancel = null; closeModal(); focusInput(); });
  [i1, i2].forEach((inp) => inp.addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") { e.preventDefault(); submit(); }
  }));
  modalCancel = () => { modalCancel = null; closeModal(); focusInput(); };
  frag.append(h, p, l1, i1, l2, i2, actions);
  actions.append(cancel, ok);
  openModal(frag);
  setTimeout(() => { i1.focus(); i1.select(); }, 30);
}

/* ---------- 이벤트 연결 ---------- */
function bindEvents() {
  $("sidebarToggle").innerHTML = ICONS.panel;
  $("collapseBtn").innerHTML = ICONS.chevronLeft;
  $("newRoomBtn").innerHTML = ICONS.plus + "<span>새 메모</span>";
  $("importJsonBtn").innerHTML = ICONS.upload + "<span>JSON 불러오기</span>";
  $("labelsBtn").innerHTML = ICONS.users + '<span class="btn-label">화자 이름</span>';
  $("copyBtn").innerHTML = ICONS.copy + '<span class="btn-label">마크다운 복사</span>';
  $("exportBtn").innerHTML = ICONS.download + '<span class="btn-label">.md 저장</span>';
  updateThemeButton();

  $("newRoomBtn").addEventListener("click", createRoom);
  $("importJsonBtn").addEventListener("click", () => {
    if (!canEdit()) return;
    $("importJsonInput").click();
  });
  $("importJsonInput").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importJsonFile(file);
  });
  $("sidebarToggle").addEventListener("click", () => setSidebarCollapsed(!sidebarCollapsed));
  $("collapseBtn").addEventListener("click", () => setSidebarCollapsed(true));
  $("backdrop").addEventListener("click", () => setSidebarCollapsed(true));
  $("themeBtn").addEventListener("click", toggleTheme);
  $("labelsBtn").addEventListener("click", openLabelsModal);
  $("copyBtn").addEventListener("click", copyMarkdown);
  $("exportBtn").addEventListener("click", exportMarkdown);
  $("spkMe").addEventListener("click", () => setSpeaker("me"));
  $("spkOther").addEventListener("click", () => setSpeaker("other"));
  $("sendBtn").addEventListener("click", sendMessage);
  $("noticeClose").addEventListener("click", hideNotice);
  $("noticeRetry").addEventListener("click", () => window.location.reload());

  const titleEl = $("roomTitle");
  titleEl.addEventListener("click", (e) => {
    if (!canEdit()) return;
    if (e.target && e.target.tagName === "INPUT") return;
    beginTitleEdit();
  });
  titleEl.addEventListener("keydown", (e) => {
    if (!canEdit() || e.target !== titleEl || editingTitle) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); beginTitleEdit(); }
  });

  let isComposingLocal = false;
  inputEl.addEventListener("input", () => { autoResizeInput(); updateSendDisabled(); });
  inputEl.addEventListener("keydown", (e) => {
    if (!canEdit()) return;
    const isTab = (e.key === "Tab" || e.code === "Tab");
    if (isTab && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      if (isComposingLocal) {
        // 한글 조합 중에 Tab을 누르면 조합 중인 글자를 먼저 확정한다.
        try { inputEl.blur(); } catch (err) { /* 무시 */ }
        isComposingLocal = false;
        toggleSpeaker();
        try { inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length); } catch (err) { /* 무시 */ }
      } else {
        toggleSpeaker();
      }
      return;
    }
    // 한글·일본어 등 IME 조합 중 Enter는 '글자 확정'용이므로 전송하지 않는다.
    // (Safari는 compositionend가 먼저 와서 isComposing이 false이고 keyCode가 229로 온다.)
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  inputEl.addEventListener("compositionstart", () => { isComposingLocal = true; });
  inputEl.addEventListener("compositionend", () => { isComposingLocal = false; });

  modalLayer.addEventListener("click", (e) => {
    if (e.target !== modalLayer) return;
    if (modalCancel) modalCancel(); else closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modalLayer.hidden) {
      if (e.isComposing || e.keyCode === 229) return;
      if (modalCancel) modalCancel(); else { closeModal(); focusInput(); }
    }
  });
}

/* ---------- 시작 ---------- */
function init() {
  const savedTheme = readStorage(THEME_KEY);
  if (savedTheme === "dark" || savedTheme === "light") {
    theme = savedTheme;
  } else {
    theme = (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  }
  applyTheme();

  const savedSidebar = readStorage(SIDEBAR_KEY);
  if (savedSidebar === "true") sidebarCollapsed = true;
  else if (savedSidebar === "false") sidebarCollapsed = false;
  else sidebarCollapsed = isMobile();
  applySidebar();

  bindEvents();
  render();
  autoResizeInput();
  startRoomsListener();

  onAuthStateChanged(auth, handleAuth);

  if (window.matchMedia) {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e) => {
      if (!readStorage(THEME_KEY)) {
        theme = e.matches ? "dark" : "light";
        applyTheme();
      }
    };
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }
}

init();
