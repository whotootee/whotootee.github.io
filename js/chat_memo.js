/* =========================================================
   채팅 메모 (chat_memo) — Firebase 웹 버전
   원본: chat_memo.py (채팅처럼 한 줄씩, Tab으로 화자 전환)

   Firestore 구조
     chat_memo/{roomId}                     { name, labels, messageCount, folder, private, createdAt, updatedAt }
     chat_memo/{roomId}/messages/{msgId}    { speaker, text, createdAt }
     chat_memo/_config/folders/index        { folders: [{ id, name }], updatedAt }  (폴더 등록표)

   - 로그인 사용자(auth.currentUser != null): 방 생성·이름 변경·삭제, 메모 작성·수정·삭제,
     폴더 만들기·이름 변경·삭제, 메모를 폴더로 이동, 메모 비공개 잠금 토글
   - 방문자(비로그인): 방 목록(폴더 포함, private === true 메모도 🔒 표시와 함께 그대로 보임)과
     공개 메모 읽기만 가능. 비공개 메모를 누르거나 ?id=로 열어도 본문(messages)은 구독·조회하지 않고
     “비공개 메모입니다.” 안내만 보여 준다. (목록 쿼리가 권한 거부되면 공개 메모 제한 쿼리로 폴백)
   - private 필드가 없거나 false면 공개 메모다. 방을 새로 만들면 항상 private: false로 저장하고,
     잠금 토글은 이 필드만 true/false로 바꾼다.
   - 폴더는 문서의 folder 필드에 폴더 id를 적어 표시한다. folder가 없거나 ""이면 폴더 밖(미분류).
     폴더 등록표는 chat_memo 컬렉션 안의 하위 경로라 기존 chat_memo/{document=**} 보안 규칙을 그대로 쓴다.
   ========================================================= */

import { db, auth } from "./firebase.js";
import {
  collection,
  query,
  where,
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
const FOLDERS_PARENT_DOC = "_config";
const FOLDERS_SUBCOLLECTION = "folders";
const FOLDERS_DOC_ID = "index";
const DEFAULT_LABELS = { me: "나", other: "반문" };
const MAX_NAME_LEN = 80;
const MAX_LABEL_LEN = 24;
const MAX_MESSAGE_LEN = 100000;
const MAX_FOLDER_NAME_LEN = 40;

const THEME_KEY = "chatMemo.theme";
const SIDEBAR_KEY = "chatMemo.sidebarCollapsed";
const ACTIVE_ROOM_KEY = "chatMemo.activeRoomId";
const COLLAPSED_FOLDERS_KEY = "chatMemo.collapsedFolders";

// 비공개 잠금 규칙 예시.
// 방 문서(chat_memo/{roomId})는 누구나 읽어 목록·제목·🔒 표시를 볼 수 있고,
// 본문(messages)은 관리자이거나 공개(private == false) 메모일 때만 읽힌다.
const RULE_TEXT = [
  "rules_version = '2';",
  "service cloud.firestore {",
  "  match /databases/{database}/documents {",
  "    match /chat_memo/_config/{document=**} {",
  "      allow read: if true;",
  "      allow write: if request.auth != null;",
  "    }",
  "    match /chat_memo/{roomId} {",
  "      allow read: if true;",
  "      allow write: if request.auth != null;",
  "      match /messages/{msgId} {",
  "        allow read: if request.auth != null ||",
  "          get(/databases/$(database)/documents/chat_memo/$(roomId)).data.private == false;",
  "        allow write: if request.auth != null;",
  "      }",
  "    }",
  "  }",
  "}"
].join("\n");

const ICONS = {
  panel: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="2" width="14" height="12" fill="#ffffff"/><path fill="#000" d="M1 2h14v1H1zM1 13h14v1H1zM1 2h1v12H1zM14 2h1v12h-1z"/><rect x="2" y="3" width="5" height="10" fill="#000080"/><rect x="8" y="4" width="6" height="1" fill="#000"/><rect x="8" y="7" width="6" height="1" fill="#000"/><rect x="8" y="10" width="4" height="1" fill="#000"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>',
  /* 화두 97 pixel toolbar icons (16×16, crisp edges) */
  sun: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><g fill="#000000"><rect x="7" y="1" width="2" height="1"/><rect x="7" y="2" width="2" height="1"/><rect x="3" y="3" width="2" height="1"/><rect x="11" y="3" width="2" height="1"/><rect x="3" y="4" width="2" height="1"/><rect x="6" y="4" width="4" height="1"/><rect x="11" y="4" width="2" height="1"/><rect x="5" y="5" width="1" height="1"/><rect x="10" y="5" width="1" height="1"/><rect x="4" y="6" width="1" height="1"/><rect x="11" y="6" width="1" height="1"/><rect x="1" y="7" width="2" height="1"/><rect x="4" y="7" width="1" height="1"/><rect x="11" y="7" width="1" height="1"/><rect x="13" y="7" width="2" height="1"/><rect x="1" y="8" width="2" height="1"/><rect x="4" y="8" width="1" height="1"/><rect x="11" y="8" width="1" height="1"/><rect x="13" y="8" width="2" height="1"/><rect x="4" y="9" width="1" height="1"/><rect x="11" y="9" width="1" height="1"/><rect x="5" y="10" width="1" height="1"/><rect x="10" y="10" width="1" height="1"/><rect x="3" y="11" width="2" height="1"/><rect x="6" y="11" width="4" height="1"/><rect x="11" y="11" width="2" height="1"/><rect x="3" y="12" width="2" height="1"/><rect x="11" y="12" width="2" height="1"/><rect x="7" y="13" width="2" height="1"/><rect x="7" y="14" width="2" height="1"/></g><g fill="#ffd84d"><rect x="6" y="5" width="4" height="1"/><rect x="5" y="6" width="6" height="1"/><rect x="5" y="7" width="6" height="1"/><rect x="5" y="8" width="6" height="1"/><rect x="5" y="9" width="6" height="1"/><rect x="6" y="10" width="4" height="1"/></g></svg>',
  moon: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><g fill="#000000"><rect x="5" y="3" width="3" height="1"/><rect x="4" y="4" width="2" height="1"/><rect x="7" y="4" width="1" height="1"/><rect x="3" y="5" width="2" height="1"/><rect x="6" y="5" width="2" height="1"/><rect x="3" y="6" width="1" height="1"/><rect x="6" y="6" width="1" height="1"/><rect x="2" y="7" width="2" height="1"/><rect x="6" y="7" width="1" height="1"/><rect x="2" y="8" width="1" height="1"/><rect x="6" y="8" width="1" height="1"/><rect x="2" y="9" width="1" height="1"/><rect x="6" y="9" width="1" height="1"/><rect x="2" y="10" width="2" height="1"/><rect x="6" y="10" width="1" height="1"/><rect x="3" y="11" width="1" height="1"/><rect x="6" y="11" width="1" height="1"/><rect x="3" y="12" width="2" height="1"/><rect x="6" y="12" width="2" height="1"/><rect x="4" y="13" width="2" height="1"/><rect x="7" y="13" width="1" height="1"/><rect x="5" y="14" width="3" height="1"/></g><g fill="#ffd84d"><rect x="6" y="4" width="1" height="1"/><rect x="5" y="5" width="1" height="1"/><rect x="4" y="6" width="2" height="1"/><rect x="4" y="7" width="2" height="1"/><rect x="3" y="8" width="3" height="1"/><rect x="3" y="9" width="3" height="1"/><rect x="4" y="10" width="2" height="1"/><rect x="4" y="11" width="2" height="1"/><rect x="5" y="12" width="1" height="1"/><rect x="6" y="13" width="1" height="1"/></g></svg>',
  newDoc: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#000" d="M3 1h8l4 4v10H3z"/><path fill="#fff" d="M4 2h6l4 4v8H4z"/><path fill="#c0c0c0" d="M10 2v4h4z"/><path fill="#808080" d="M10 2l4 4h-1.5L10 3.5z"/></svg>',
  openFolder: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#000" d="M1 3h5l1 2h8v9H1z"/><path fill="#e0a800" d="M2 4h3l1 2h8v1H2z"/><path fill="#000" d="M4 6h11l-2 8H1z"/><path fill="#ffff00" d="M5 7h9l-1 6H3z"/><path fill="#fff28a" d="M5 7h9v1H5z"/></svg>',
  copy: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#000" d="M2 1h8v11H2z"/><path fill="#fff" d="M3 2h6v9H3z"/><path fill="#808080" d="M4 4h4v1H4zM4 6h4v1H4z"/><path fill="#000" d="M6 4h8v11H6z"/><path fill="#fff" d="M7 5h6v9H7z"/><path fill="#000080" d="M8 7h4v1H8zM8 9h4v1H8zM8 11h3v1H8z"/></svg>',
  save: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#000" d="M1 1h11l3 3v11H1z"/><path fill="#c0c0c0" d="M4 2h7v5H4z"/><path fill="#404040" d="M8 2h2v4H8z"/><path fill="#fff" d="M4 9h8v6H4z"/><path fill="#000080" d="M5 10h6v1H5z"/><path fill="#808080" d="M5 12h6v1H5z"/></svg>',
  folderMove: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><path fill="#000" d="M1 3h5l1 2h8v9H1z"/><path fill="#fff" d="M2 4h3l1 2h8v1H2z"/><path fill="#000" d="M4 6h11l-2 8H1z"/><path fill="#ffff00" d="M5 7h9l-1 6H3z"/><path fill="#fff28a" d="M5 7h9v1H5z"/><path fill="#000080" d="M7 10h5v1H7z"/><path fill="#000080" d="M10 8h2v5h-2z"/></svg>',
  plus: '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="3" width="2" height="10" fill="currentColor"/><rect x="3" y="7" width="10" height="2" fill="currentColor"/></svg>',
  gadada: '<svg viewBox="0 0 16 16" aria-hidden="true"><text x="0" y="7.5" font-size="7.5" font-weight="800" font-family="Apple SD Gothic Neo, Malgun Gothic, Noto Sans CJK KR, Noto Sans KR, sans-serif" fill="#0000d0">가</text><text x="7.5" y="7.5" font-size="7.5" font-weight="800" font-family="Apple SD Gothic Neo, Malgun Gothic, Noto Sans CJK KR, Noto Sans KR, sans-serif" fill="#008080">나</text><text x="3.5" y="14.5" font-size="7.5" font-weight="800" font-family="Apple SD Gothic Neo, Malgun Gothic, Noto Sans CJK KR, Noto Sans KR, sans-serif" fill="#111111">다</text></svg>'
};

/* ---------- 상태 ---------- */
const state = {
  rooms: [],
  roomsLoaded: false,
  folders: [],
  loadError: null,
  activeRoomId: null,
  requestedRoomId: null,
  urlRoomId: null,
  blockedRoomId: null,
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
let unsubFolders = null;
let subscribedRoomId = null;
let collapsedFolders = new Set();
let draggedRoomId = null;
let privacyPending = false;
let roomsMode = "full";
let roomsFallbackUsed = false;
const backfilledRoomIds = new Set();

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
function roomsSorted(list) {
  return (list || visibleRooms()).slice().sort((a, b) => {
    const ta = tsToDate(a.updatedAt) || tsToDate(a.createdAt);
    const tb = tsToDate(b.updatedAt) || tsToDate(b.createdAt);
    const va = ta ? ta.getTime() : Number.MAX_SAFE_INTEGER;
    const vb = tb ? tb.getTime() : Number.MAX_SAFE_INTEGER;
    if (va !== vb) return vb - va;
    return String(a.id).localeCompare(String(b.id));
  });
}
function activeRoomRecord() {
  if (!state.activeRoomId) return null;
  return state.rooms.find((r) => r.id === state.activeRoomId) || null;
}
function activeRoom() {
  return activeRoomRecord();
}
// 비로그인 방문자가 비공개 메모를 고른 상태. 제목·목록은 보이되 본문은 절대 불러오지 않는다.
function isLockedForViewer(room) {
  return !!room && !canEdit() && isPrivateRoom(room);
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
function isPrivateRoom(room) { return !!room && room.private === true; }
// 비로그인 방문자에게도 비공개 메모가 목록에 그대로 보인다. (본문만 잠금)
function visibleRooms() {
  return state.rooms;
}

/* ---------- 폴더 도우미 ---------- */
function foldersDocRef() {
  // chat_memo/{document=**} 보안 규칙 밖으로 나가지 않으면서,
  // room 목록(collection chat_memo)에는 잡히지 않는 하위 경로에 폴더 등록표를 둔다.
  return doc(db, ROOMS_COLLECTION, FOLDERS_PARENT_DOC, FOLDERS_SUBCOLLECTION, FOLDERS_DOC_ID);
}
function normalizeFolders(data) {
  const raw = data && Array.isArray(data.folders) ? data.folders : [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim().slice(0, MAX_FOLDER_NAME_LEN) : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out;
}
function folderById(id) {
  if (!id) return null;
  return state.folders.find((f) => f.id === id) || null;
}
function roomFolderId(room) {
  const id = room && typeof room.folder === "string" ? room.folder : "";
  return id && folderById(id) ? id : "";
}
function folderNameTaken(name, exceptId) {
  const key = name.trim().toLowerCase();
  return state.folders.some((f) => f.id !== exceptId && f.name.trim().toLowerCase() === key);
}
function newFolderId() {
  return "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function readCollapsedFolders() {
  try {
    const raw = JSON.parse(readStorage(COLLAPSED_FOLDERS_KEY) || "[]");
    collapsedFolders = new Set(Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []);
  } catch (e) {
    collapsedFolders = new Set();
  }
}
function persistCollapsedFolders() {
  writeStorage(COLLAPSED_FOLDERS_KEY, JSON.stringify(Array.from(collapsedFolders)));
}
function toggleFolder(id) {
  if (!folderById(id)) return;
  if (collapsedFolders.has(id)) collapsedFolders.delete(id);
  else collapsedFolders.add(id);
  persistCollapsedFolders();
  renderSidebar();
}
function restoreComposerFocus() {
  if (canEdit() && !isMobile()) focusInput();
}

/* ---------- Firestore 폴더 등록표 구독 ---------- */
function startFoldersListener() {
  if (unsubFolders) return;
  unsubFolders = onSnapshot(foldersDocRef(), (snap) => {
    state.folders = snap.exists() ? normalizeFolders(snap.data()) : [];
    renderSidebar();
  }, (error) => {
    // 폴더를 못 불러와도 메모 방 목록은 그대로 보여 준다.
    console.warn("chat_memo 폴더 목록 불러오기 실패:", error);
    state.folders = [];
    renderSidebar();
  });
}

async function writeFolders(nextFolders) {
  const prev = state.folders;
  const clean = nextFolders.map((f) => ({ id: f.id, name: f.name }));
  state.folders = clean;
  renderSidebar();
  try {
    await setDoc(foldersDocRef(), { folders: clean, updatedAt: serverTimestamp() });
    return true;
  } catch (error) {
    state.folders = prev;
    renderSidebar();
    showToast(describeWriteError(error, "폴더를 저장하지 못했어요"));
    return false;
  }
}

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
// 로그인 여부와 관계없이 방 목록이 늦게 도착하거나 연결이 막혔을 때
// 빈 화면("불러오는 중…")에 갇히지 않도록 안내하고, 도착하면 조용히 닫는다.
let roomsTimeoutTimer = null;
let messagesTimeoutTimer = null;
let timeoutNoticeShown = false;
function clearRoomsTimeout() {
  if (roomsTimeoutTimer) { clearTimeout(roomsTimeoutTimer); roomsTimeoutTimer = null; }
  if (timeoutNoticeShown) {
    timeoutNoticeShown = false;
    if (!state.loadError) hideNotice();
  }
}
function armRoomsTimeout() {
  if (roomsTimeoutTimer) clearTimeout(roomsTimeoutTimer);
  roomsTimeoutTimer = setTimeout(() => {
    roomsTimeoutTimer = null;
    if (state.roomsLoaded || state.loadError) return;
    timeoutNoticeShown = true;
    showNotice({
      title: "메모를 불러오는 데 시간이 걸리고 있어요",
      body: "네트워크 연결을 확인하거나 잠시 후 ‘다시 시도’를 눌러 주세요."
    });
  }, 12000);
}

function roomsQuery(mode) {
  const base = collection(db, ROOMS_COLLECTION);
  if (mode === "public") {
    // 비로그인 방문자용 쿼리. 보안 규칙이 resource.data.private을 검사하면
    // 규칙과 같은 제약을 쿼리에 넣어야 목록이 통째로 거부되지 않는다.
    return query(base, where("private", "==", false));
  }
  return base;
}

function stopRoomsListener() {
  if (unsubRooms) { unsubRooms(); unsubRooms = null; }
}

function startRoomsListener(mode) {
  stopRoomsListener();
  const nextMode = mode || (canEdit() ? "full" : roomsMode);
  roomsMode = nextMode;
  unsubRooms = onSnapshot(roomsQuery(nextMode), (snap) => {
    clearRoomsTimeout();
    state.roomsLoaded = true;
    state.loadError = null;
    state.rooms = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    backfillPrivateFlags();
    ensureActiveRoom();
    render();
    subscribeActiveMessages();
  }, (error) => {
    if (roomsTimeoutTimer) { clearTimeout(roomsTimeoutTimer); roomsTimeoutTimer = null; }
    timeoutNoticeShown = false;
    // 지금 규칙이 allow read: if true면 전체 목록이 그대로 열린다.
    // 나중에 비공개 규칙으로 바꿔 비로그인 전체 목록이 거부되면 공개 메모만 묻는 제한 쿼리로 한 번 갈아탄다.
    if (nextMode === "full" && !canEdit() && isPermissionDenied(error) && !roomsFallbackUsed) {
      roomsFallbackUsed = true;
      armRoomsTimeout();
      startRoomsListener("public");
      return;
    }
    state.roomsLoaded = true;
    handleLoadError(error);
    render();
  });
}

// private 필드가 없던 예전 메모 문서에는 공개(false)를 한 번만 적어 둔다.
// (제한 쿼리 where('private','==',false)와 보안 규칙 resource.data.private == false를 만족시키기 위해서)
function backfillPrivateFlags() {
  if (!canEdit() || !state.roomsLoaded) return;
  for (const room of state.rooms) {
    if (typeof room.private === "boolean") continue;
    if (backfilledRoomIds.has(room.id)) continue;
    backfilledRoomIds.add(room.id);
    updateDoc(doc(db, ROOMS_COLLECTION, room.id), { private: false }).catch((error) => {
      console.warn("chat_memo 공개 상태 기본값 저장 실패:", error);
    });
  }
}

function ensureActiveRoom() {
  // 비로그인 방문자가 없는 메모 주소를 연 상태는 그 화면을 유지한다.
  if (state.blockedRoomId) return;
  const sorted = roomsSorted(visibleRooms());
  if (state.requestedRoomId) {
    const reqId = state.requestedRoomId;
    state.requestedRoomId = null;
    const reqRoom = state.rooms.find((r) => r.id === reqId) || null;
    if (!reqRoom && !canEdit()) {
      // 비로그인 방문자가 없는 메모 주소를 열려 하면 존재 여부를 알리지 않고 안내만 보여 준다.
      state.blockedRoomId = reqId;
      state.activeRoomId = null;
      return;
    }
    if (reqRoom) {
      // 비공개 메모 링크라도 방문자에게는 그 메모를 고른 상태로 두고 본문 대신 안내 화면을 보여 준다.
      state.activeRoomId = reqId;
      state.blockedRoomId = null;
      writeStorage(ACTIVE_ROOM_KEY, reqId);
      return;
    }
  }
  const fromStorage = !state.activeRoomId;
  const candidate = state.activeRoomId || readStorage(ACTIVE_ROOM_KEY);
  const candRoom = candidate ? (state.rooms.find((r) => r.id === candidate) || null) : null;
  if (candRoom) {
    // 방문자가 저장해 둔 마지막 메모가 비공개면, 기본 진입에서는 공개 메모를 먼저 연다.
    if (fromStorage && isLockedForViewer(candRoom)) {
      const firstPublic = sorted.find((r) => !isPrivateRoom(r));
      state.activeRoomId = firstPublic ? firstPublic.id : candRoom.id;
    } else {
      state.activeRoomId = candidate;
    }
  } else {
    // 비로그인 방문자가 처음 들어오면 공개 메모를 먼저 연다. (공개 메모가 없으면 첫 메모의 잠금 안내)
    const firstPublic = !canEdit() ? sorted.find((r) => !isPrivateRoom(r)) : null;
    state.activeRoomId = firstPublic ? firstPublic.id : (sorted.length ? sorted[0].id : null);
  }
  if (state.activeRoomId) writeStorage(ACTIVE_ROOM_KEY, state.activeRoomId);
  else removeStorage(ACTIVE_ROOM_KEY);
}

function subscribeActiveMessages() {
  const roomId = state.activeRoomId;
  const room = activeRoomRecord();
  // 비공개 메모를 방문자가 보고 있으면 본문 구독을 끊고 절대 다시 붙이지 않는다.
  if (state.blockedRoomId || !roomId || !room || isLockedForViewer(room)) {
    if (unsubMessages) { unsubMessages(); unsubMessages = null; }
    if (messagesTimeoutTimer) { clearTimeout(messagesTimeoutTimer); messagesTimeoutTimer = null; }
    subscribedRoomId = null;
    state.messagesReady = false;
    if (roomId && !canEdit()) delete state.messagesByRoom[roomId];
    render();
    return;
  }
  if (subscribedRoomId === roomId && unsubMessages) return;
  if (unsubMessages) { unsubMessages(); unsubMessages = null; }
  if (messagesTimeoutTimer) { clearTimeout(messagesTimeoutTimer); messagesTimeoutTimer = null; }
  subscribedRoomId = roomId;
  state.messagesReady = !!state.messagesByRoom[roomId];
  const msgsRef = collection(db, ROOMS_COLLECTION, roomId, "messages");
  unsubMessages = onSnapshot(msgsRef, (snap) => {
    clearMessagesTimeout();
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    list.sort(compareMessages);
    state.messagesByRoom[roomId] = list;
    if (state.activeRoomId === roomId) {
      state.messagesReady = true;
      render({ scroll: "bottom" });
    }
  }, (error) => {
    clearMessagesTimeout();
    if (state.activeRoomId === roomId) {
      state.messagesReady = true;
      handleLoadError(error);
      render();
    }
  });
  messagesTimeoutTimer = setTimeout(() => {
    messagesTimeoutTimer = null;
    if (state.activeRoomId !== roomId || state.messagesReady || state.loadError) return;
    timeoutNoticeShown = true;
    showNotice({
      title: "메모를 불러오는 데 시간이 걸리고 있어요",
      body: "네트워크 연결을 확인하거나 잠시 후 ‘다시 시도’를 눌러 주세요."
    });
  }, 12000);
}

function clearMessagesTimeout() {
  if (messagesTimeoutTimer) { clearTimeout(messagesTimeoutTimer); messagesTimeoutTimer = null; }
  if (timeoutNoticeShown) {
    timeoutNoticeShown = false;
    if (!state.loadError) hideNotice();
  }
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
  btn.setAttribute("aria-label", theme === "dark" ? "라이트 모드로" : "다크 모드로");
}
function applyTheme() {
  document.documentElement.dataset.theme = theme;
  updateThemeButton();
}
function setThemeMode(mode) {
  if (mode !== "dark" && mode !== "light") return;
  theme = mode;
  applyTheme();
  writeStorage(THEME_KEY, theme);
}
function toggleTheme() {
  setThemeMode(theme === "dark" ? "light" : "dark");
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

/* ---------- 인증 ---------- */
function handleAuth(user) {
  const nextEditor = !!user;
  const firstResolve = !state.authResolved;
  const roleChanged = state.authResolved && state.editor !== nextEditor;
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
  if (firstResolve || roleChanged) {
    // 인증 결과가 정해지면 방 목록을 그 역할에 맞는 쿼리로 다시 붙이고 URL ?id= 요청을 다시 적용한다.
    roomsFallbackUsed = false;
    roomsMode = "full";
    state.blockedRoomId = null;
    state.requestedRoomId = state.urlRoomId;
    state.activeRoomId = null;
    state.messagesReady = false;
    if (unsubMessages) { unsubMessages(); unsubMessages = null; }
    subscribedRoomId = null;
    armRoomsTimeout();
    startRoomsListener("full");
    backfillPrivateFlags();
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
  const rooms = roomsSorted(visibleRooms());
  let folders = state.folders.slice();
  const folderIds = new Set(folders.map((f) => f.id));
  const roomsByFolder = new Map();
  const loose = [];
  for (const room of rooms) {
    const fid = typeof room.folder === "string" && folderIds.has(room.folder) ? room.folder : "";
    if (fid) {
      if (!roomsByFolder.has(fid)) roomsByFolder.set(fid, []);
      roomsByFolder.get(fid).push(room);
    } else {
      // 폴더가 없거나, 없는 폴더를 가리키는 메모는 폴더 밖에 그대로 보여 준다.
      loose.push(room);
    }
  }
  if (!rooms.length && !folders.length) {
    appendRoomEmpty(list, state.editor ? "아직 메모 방이 없어요.\n위쪽 툴바의 새 문서 아이콘으로 시작해 보세요." : "아직 메모 방이 없어요.");
    return;
  }
  for (const folder of folders) {
    list.appendChild(buildFolderEl(folder, roomsByFolder.get(folder.id) || []));
  }
  if (folders.length && loose.length) {
    const gap = document.createElement("div");
    gap.className = "folder-gap";
    gap.setAttribute("aria-hidden", "true");
    list.appendChild(gap);
  }
  for (const room of loose) {
    appendBuiltRoom(list, room, folders.length > 0);
  }
}

function appendBuiltRoom(container, room, indent) {
  const item = buildRoomItem(room, { indent: !!indent });
  container.appendChild(item);
  if (item._focusRename) item._focusRename();
}

function buildFolderEl(folder, rooms) {
  const group = document.createElement("div");
  group.className = "folder-group";
  group.dataset.folderId = folder.id;

  const row = document.createElement("div");
  const collapsed = collapsedFolders.has(folder.id);
  row.className = "folder-item" + (collapsed ? " collapsed" : "");
  row.setAttribute("role", "button");
  row.tabIndex = 0;
  row.setAttribute("aria-expanded", String(!collapsed));
  row.setAttribute("aria-label", folder.name + " 폴더, 메모 " + rooms.length + "개");

  const caret = document.createElement("span");
  caret.className = "folder-caret";
  caret.setAttribute("aria-hidden", "true");
  caret.textContent = "▸";
  const ico = document.createElement("span");
  ico.className = "folder-ico";
  ico.setAttribute("aria-hidden", "true");
  ico.innerHTML = ICONS.openFolder;
  const name = document.createElement("span");
  name.className = "folder-name";
  name.textContent = folder.name;
  name.title = folder.name;
  const count = document.createElement("span");
  count.className = "folder-count";
  count.textContent = "(" + rooms.length + ")";
  row.append(caret, ico, name, count);

  if (canEdit()) {
    const tools = document.createElement("div");
    tools.className = "folder-tools";
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "mini-btn";
    addBtn.title = "이 폴더에 새 메모";
    addBtn.setAttribute("aria-label", folder.name + " 폴더에 새 메모");
    addBtn.innerHTML = ICONS.plus;
    addBtn.addEventListener("click", (e) => { e.stopPropagation(); createRoom(folder.id); });
    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "mini-btn";
    renameBtn.title = "폴더 이름 바꾸기";
    renameBtn.setAttribute("aria-label", folder.name + " 폴더 이름 바꾸기");
    renameBtn.innerHTML = ICONS.edit;
    renameBtn.addEventListener("click", (e) => { e.stopPropagation(); renameFolder(folder); });
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "mini-btn danger";
    delBtn.title = "폴더 삭제";
    delBtn.setAttribute("aria-label", folder.name + " 폴더 삭제");
    delBtn.innerHTML = ICONS.trash;
    delBtn.addEventListener("click", (e) => { e.stopPropagation(); askDeleteFolder(folder); });
    tools.append(addBtn, renameBtn, delBtn);
    row.append(tools);
  }

  row.addEventListener("click", () => toggleFolder(folder.id));
  row.addEventListener("keydown", (e) => {
    if (e.target !== row) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleFolder(folder.id); }
  });

  if (canEdit()) {
    row.addEventListener("dragover", (e) => {
      if (!draggedRoomId) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      row.classList.add("drag-over");
    });
    row.addEventListener("dragleave", () => row.classList.remove("drag-over"));
    row.addEventListener("drop", (e) => {
      if (!draggedRoomId) return;
      e.preventDefault();
      row.classList.remove("drag-over");
      const roomId = draggedRoomId;
      draggedRoomId = null;
      setRoomFolder(roomId, folder.id);
    });
  }

  group.appendChild(row);
  if (!collapsed) {
    for (const room of rooms) appendBuiltRoom(group, room, true);
  }
  return group;
}

function buildRoomItem(room, opts) {
  opts = opts || {};
  const item = document.createElement("div");
  item.className = "room-item" + (room.id === state.activeRoomId ? " active" : "") + (opts.indent ? " in-folder" : "");
  item.dataset.id = room.id;
  item.setAttribute("role", "button");
  item.tabIndex = 0;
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
    item._focusRename = () => { input.focus(); input.select(); };
    return item;
  }
  const main = document.createElement("div");
  main.className = "room-item-main";
  const name = document.createElement("div");
  name.className = "room-name";
  name.title = room.name;
  if (room.private === true) {
    const lock = document.createElement("span");
    lock.className = "room-lock";
    lock.textContent = "🔒";
    lock.title = "비공개 메모";
    lock.setAttribute("aria-label", "비공개 메모");
    name.appendChild(lock);
  }
  const nameText = document.createElement("span");
  nameText.className = "room-name-text";
  nameText.textContent = room.name;
  name.appendChild(nameText);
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
    const moveBtn = document.createElement("button");
    moveBtn.type = "button";
    moveBtn.className = "mini-btn";
    moveBtn.title = "폴더로 이동";
    moveBtn.setAttribute("aria-label", "메모를 폴더로 이동");
    moveBtn.innerHTML = ICONS.folderMove;
    moveBtn.addEventListener("click", (e) => { e.stopPropagation(); openMoveModal(room); });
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
    tools.append(moveBtn, renameBtn, delBtn);
    item.append(tools);

    // 데스크톱: 메모를 폴더 머리글에 끌어다 놓아도 옮길 수 있다.
    item.draggable = true;
    item.addEventListener("dragstart", (e) => {
      draggedRoomId = room.id;
      item.classList.add("dragging");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        try { e.dataTransfer.setData("text/plain", room.id); } catch (err) { /* 무시 */ }
      }
    });
    item.addEventListener("dragend", () => {
      draggedRoomId = null;
      item.classList.remove("dragging");
      document.querySelectorAll(".folder-item.drag-over").forEach((x) => x.classList.remove("drag-over"));
    });
  }

  item.addEventListener("click", () => selectRoom(room.id));
  item.addEventListener("keydown", (e) => {
    if (e.target !== item) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectRoom(room.id); }
  });
  return item;
}

function appendRoomEmpty(list, text) {
  const empty = document.createElement("div");
  empty.className = "room-empty";
  empty.textContent = text;
  list.appendChild(empty);
}

/* ---------- 화두 97 제목 표시줄 파일 이름 ---------- */
// 현재 방 이름을 화두 97 문서 이름으로 보여준다. 방이 없거나 기본 이름('새 메모')이면 noname01.hwp.
function hwpFileName(room) {
  const name = room && typeof room.name === "string" ? room.name.trim() : "";
  if (!name || /^새 메모(\s*\d+)?$/.test(name)) return "noname01.hwp";
  return name + ".hwp";
}
function updateHwpTitle(room) {
  const el = $("hwpFilename");
  if (!el) return;
  el.textContent = hwpFileName(room);
  el.title = room ? "현재 방: " + room.name : "채팅 메모";
}

function renderHeader() {
  const room = activeRoom();
  const titleEl = $("roomTitle");
  updateHwpTitle(room);
  titleEl.textContent = "";
  updatePrivacyToggle(room);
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
  if (isLockedForViewer(room)) {
    $("roomMeta").textContent = "비공개 메모 · 메시지 " + roomCount(room) + "개";
    return;
  }
  $("roomMeta").textContent = "메시지 " + roomCount(room) + "개 · 화자 " + labels.me + " / " + labels.other;
}

/* ---------- 메모 비공개 잠금 토글 ---------- */
function updatePrivacyToggle(room) {
  const btn = $("privacyToggle");
  if (!btn) return;
  const show = canEdit() && !!room;
  btn.hidden = !show;
  if (!show) return;
  const priv = room.private === true;
  btn.classList.toggle("is-private", priv);
  btn.textContent = priv ? "🔒" : "🔓";
  btn.setAttribute("aria-pressed", String(priv));
  btn.title = priv ? "비공개 메모 (누르면 공개)" : "공개 메모 (누르면 비공개)";
  btn.setAttribute("aria-label", priv ? "비공개 메모 (누르면 공개)" : "공개 메모 (누르면 비공개)");
}

async function togglePrivate() {
  if (!canEdit() || privacyPending) return;
  const room = activeRoom();
  if (!room) return;
  const next = room.private !== true;
  const prev = room.private;
  privacyPending = true;
  // 화면에 먼저 반영하고, 실패하면 되돌린다.
  room.private = next;
  renderHeader();
  renderSidebar();
  try {
    await updateDoc(doc(db, ROOMS_COLLECTION, room.id), { private: next });
    showToast(next ? "비공개 메모로 바꿨어요" : "공개 메모로 바꿨어요");
  } catch (error) {
    if (prev === undefined) delete room.private;
    else room.private = prev;
    renderHeader();
    renderSidebar();
    showToast(describeWriteError(error, "잠금 상태를 바꾸지 못했어요"));
  } finally {
    privacyPending = false;
  }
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

  if (state.blockedRoomId) {
    appendEmpty("비공개 메모입니다.", { note: "로그인한 뒤에 볼 수 있어요." });
    return;
  }

  // 방문자가 비공개 메모를 고른 경우: 제목만 보이고 본문 자리에는 안내만 띄운다.
  if (isLockedForViewer(room)) {
    appendEmpty("비공개 메모입니다.", { note: "로그인한 뒤에 볼 수 있어요." });
    return;
  }

  if (!room) {
    if (!state.roomsLoaded) { appendEmpty("불러오는 중…"); return; }
    if (state.loadError) { appendEmpty("메모를 불러오지 못했어요"); return; }
    if (state.editor) {
      appendEmpty("아직 메모 방이 없어요", { action: { label: "첫 메모 만들기", fn: () => createRoom() }, keys: true });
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
  state.blockedRoomId = null;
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

async function createRoom(folderId) {
  if (!canEdit()) return;
  // 폴더 안의 '+'로 만들면 그 폴더에, 툴바 새 문서로 만들면 현재 열린 메모의 폴더를 따라간다.
  let fid = "";
  if (typeof folderId === "string") fid = folderById(folderId) ? folderId : "";
  else fid = roomFolderId(activeRoom());
  const existing = new Set(state.rooms.map((r) => r.name));
  let name = "새 메모";
  let n = 2;
  while (existing.has(name)) { name = "새 메모 " + n; n += 1; }
  const ref = doc(collection(db, ROOMS_COLLECTION));
  const room = { id: ref.id, name, labels: { ...DEFAULT_LABELS }, messageCount: 0, folder: fid, private: false, createdAt: null, updatedAt: null };
  // 화면에 먼저 반영하고, 실패하면 되돌린다.
  state.rooms = [room, ...state.rooms];
  state.messagesByRoom[ref.id] = [];
  if (fid) { collapsedFolders.delete(fid); persistCollapsedFolders(); }
  switchToRoom(ref.id, { closeDrawer: true });
  try {
    await setDoc(ref, {
      name,
      labels: { ...DEFAULT_LABELS },
      messageCount: 0,
      folder: fid,
      private: false,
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

/* ---------- 폴더 만들기 / 이름 변경 / 삭제 / 메모 옮기기 ---------- */
function folderNameDialog(opts) {
  return new Promise((resolve) => {
    const frag = document.createElement("div");
    const h = document.createElement("h3");
    h.textContent = opts.title || "폴더";
    const p = document.createElement("p");
    p.textContent = opts.body || "";
    const label = document.createElement("label");
    label.textContent = "폴더 이름";
    label.htmlFor = "folderNameInput";
    const input = document.createElement("input");
    input.type = "text";
    input.id = "folderNameInput";
    input.value = opts.initial || "";
    input.maxLength = MAX_FOLDER_NAME_LEN;
    input.placeholder = "예: 독서";
    input.autocomplete = "off";
    const actions = document.createElement("div");
    actions.className = "modal-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "btn";
    cancel.textContent = "취소";
    const ok = document.createElement("button");
    ok.type = "button";
    ok.className = "btn primary";
    ok.textContent = opts.confirmLabel || "확인";
    const finish = (val) => { modalCancel = null; closeModal(); resolve(val); };
    const submit = () => {
      const name = input.value.trim().replace(/\s+/g, " ").slice(0, MAX_FOLDER_NAME_LEN);
      if (!name) { showToast("폴더 이름을 입력해 주세요"); input.focus(); return; }
      if (folderNameTaken(name, opts.exceptId)) { showToast("같은 이름의 폴더가 있어요"); input.focus(); input.select(); return; }
      finish(name);
    };
    ok.addEventListener("click", submit);
    cancel.addEventListener("click", () => finish(null));
    input.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") { e.preventDefault(); submit(); }
    });
    modalCancel = () => finish(null);
    frag.append(h);
    if (opts.body) frag.append(p);
    frag.append(label, input, actions);
    actions.append(cancel, ok);
    openModal(frag);
    setTimeout(() => { input.focus(); input.select(); }, 30);
  });
}

async function createFolder() {
  if (!canEdit()) return null;
  const name = await folderNameDialog({
    title: "새 폴더",
    body: "메모를 묶어 둘 폴더의 이름을 정해 주세요.",
    confirmLabel: "만들기"
  });
  if (!name) { restoreComposerFocus(); return null; }
  const folder = { id: newFolderId(), name };
  const ok = await writeFolders([...state.folders, folder]);
  if (!ok) return null;
  showToast("‘" + name + "’ 폴더를 만들었어요");
  return folder;
}

async function renameFolder(folder) {
  if (!canEdit() || !folderById(folder.id)) return;
  const name = await folderNameDialog({
    title: "폴더 이름 바꾸기",
    body: "",
    initial: folder.name,
    confirmLabel: "저장",
    exceptId: folder.id
  });
  if (name === null) { restoreComposerFocus(); return; }
  if (!name || name === folder.name) return;
  const ok = await writeFolders(state.folders.map((f) => (f.id === folder.id ? { ...f, name } : f)));
  if (ok) showToast("폴더 이름을 바꿨어요");
}

async function askDeleteFolder(folder) {
  if (!canEdit() || !folderById(folder.id)) return;
  const affected = state.rooms.filter((r) => r.folder === folder.id);
  const body = affected.length
    ? "‘" + folder.name + "’ 폴더를 지울까요? 안의 메모 " + affected.length + "개는 지워지지 않고 폴더 밖으로 나와요."
    : "‘" + folder.name + "’ 폴더를 지울까요?";
  const ok = await confirmDialog("폴더 삭제", body, "삭제");
  if (!ok) { restoreComposerFocus(); return; }
  try {
    const batch = writeBatch(db);
    for (const room of affected) batch.update(doc(db, ROOMS_COLLECTION, room.id), { folder: "" });
    batch.set(foldersDocRef(), {
      folders: state.folders.filter((f) => f.id !== folder.id).map((f) => ({ id: f.id, name: f.name })),
      updatedAt: serverTimestamp()
    });
    await batch.commit();
    collapsedFolders.delete(folder.id);
    persistCollapsedFolders();
    renderSidebar();
    showToast("‘" + folder.name + "’ 폴더를 지웠어요");
  } catch (error) {
    showToast(describeWriteError(error, "폴더를 지우지 못했어요"));
  }
}

async function setRoomFolder(roomId, folderId) {
  if (!canEdit()) return;
  const room = state.rooms.find((r) => r.id === roomId);
  if (!room) return;
  const fid = folderId && folderById(folderId) ? folderId : "";
  if ((room.folder || "") === fid) return;
  try {
    await updateDoc(doc(db, ROOMS_COLLECTION, roomId), { folder: fid });
    if (fid) {
      collapsedFolders.delete(fid);
      persistCollapsedFolders();
    }
    renderSidebar();
    showToast(fid ? "‘" + folderById(fid).name + "’ 폴더로 옮겼어요" : "폴더 밖으로 옮겼어요");
  } catch (error) {
    showToast(describeWriteError(error, "옮기지 못했어요"));
  }
}

function openMoveModal(roomArg) {
  if (!canEdit()) return;
  const room = state.rooms.find((r) => r.id === roomArg.id);
  if (!room) return;
  const current = roomFolderId(room);
  const frag = document.createElement("div");
  const h = document.createElement("h3");
  h.textContent = "폴더로 이동";
  const p = document.createElement("p");
  p.textContent = "‘" + room.name + "’ 메모를 어느 폴더에 넣을까요?";
  const listEl = document.createElement("div");
  listEl.className = "folder-pick-list";
  const mkPick = (label, fid) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "folder-pick" + (fid === current ? " current" : "");
    const t = document.createElement("span");
    t.textContent = label;
    const c = document.createElement("span");
    c.className = "pick-count";
    c.textContent = String(fid
      ? state.rooms.filter((r) => r.folder === fid).length
      : state.rooms.filter((r) => !roomFolderId(r)).length);
    b.append(t, c);
    b.addEventListener("click", async () => {
      modalCancel = null;
      closeModal();
      await setRoomFolder(room.id, fid);
      restoreComposerFocus();
    });
    return b;
  };
  listEl.appendChild(mkPick("폴더 없음", ""));
  for (const folder of state.folders) listEl.appendChild(mkPick(folder.name, folder.id));
  const newBtn = document.createElement("button");
  newBtn.type = "button";
  newBtn.className = "folder-pick new";
  newBtn.textContent = "+ 새 폴더 만들어 여기에 넣기";
  newBtn.addEventListener("click", async () => {
    modalCancel = null;
    closeModal();
    const folder = await createFolder();
    if (folder) await setRoomFolder(room.id, folder.id);
    restoreComposerFocus();
  });
  listEl.appendChild(newBtn);
  const actions = document.createElement("div");
  actions.className = "modal-actions";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "btn";
  cancel.textContent = "닫기";
  cancel.addEventListener("click", () => { modalCancel = null; closeModal(); restoreComposerFocus(); });
  actions.append(cancel);
  frag.append(h, p, listEl, actions);
  modalCancel = () => { modalCancel = null; closeModal(); restoreComposerFocus(); };
  openModal(frag);
  setTimeout(() => { const first = listEl.querySelector(".folder-pick.current") || listEl.querySelector(".folder-pick"); if (first) first.focus(); }, 30);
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
  if (!room || isLockedForViewer(room)) return;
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
  if (!room || isLockedForViewer(room)) return;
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
  const btn = $("importDocBtn");
  if (btn) btn.disabled = true;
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
    if (btn) btn.disabled = false;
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
  // 화면 요소 하나가 없거나 오래된 캐시와 섞여도 전체 초기화가 멈추지 않도록
  // 모든 요소 접근을 null-안전하게 묶는다.
  const setHTML = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };
  const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };

  setHTML("sidebarToggle", ICONS.panel);
  setHTML("newDocBtn", ICONS.newDoc);
  setHTML("importDocBtn", ICONS.openFolder);
  setHTML("labelsBtn", ICONS.gadada);
  setHTML("copyBtn", ICONS.copy);
  setHTML("exportBtn", ICONS.save);
  updateThemeButton();

  on("newDocBtn", "click", () => createRoom());
  on("newFolderBtn", "click", () => createFolder());
  const pickImportFile = () => {
    if (!canEdit()) return;
    const input = $("importJsonInput");
    if (input) input.click();
  };
  on("importDocBtn", "click", pickImportFile);
  on("importJsonInput", "change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) importJsonFile(file);
  });
  on("sidebarToggle", "click", () => setSidebarCollapsed(!sidebarCollapsed));
  on("backdrop", "click", () => setSidebarCollapsed(true));
  on("privacyToggle", "click", togglePrivate);
  on("themeBtn", "click", toggleTheme);
  on("labelsBtn", "click", openLabelsModal);
  on("copyBtn", "click", copyMarkdown);
  on("exportBtn", "click", exportMarkdown);
  on("spkMe", "click", () => setSpeaker("me"));
  on("spkOther", "click", () => setSpeaker("other"));
  on("sendBtn", "click", sendMessage);
  on("noticeClose", "click", hideNotice);
  on("noticeRetry", "click", () => window.location.reload());

  const titleEl = $("roomTitle");
  if (titleEl) {
    titleEl.addEventListener("click", (e) => {
      if (!canEdit()) return;
      if (e.target && e.target.tagName === "INPUT") return;
      beginTitleEdit();
    });
    titleEl.addEventListener("keydown", (e) => {
      if (!canEdit() || e.target !== titleEl || editingTitle) return;
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); beginTitleEdit(); }
    });
  }

  let isComposingLocal = false;
  if (inputEl) {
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
  }

  if (modalLayer) {
    modalLayer.addEventListener("click", (e) => {
      if (e.target !== modalLayer) return;
      if (modalCancel) modalCancel(); else closeModal();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalLayer && !modalLayer.hidden) {
      if (e.isComposing || e.keyCode === 229) return;
      if (modalCancel) modalCancel(); else { closeModal(); focusInput(); }
    }
  });
}

/* ---------- 시작 ---------- */
function init() {
  try {
    const urlId = new URLSearchParams(window.location.search).get("id");
    state.urlRoomId = urlId && urlId.trim() ? urlId.trim() : null;
  } catch (e) {
    state.urlRoomId = null;
  }
  state.requestedRoomId = state.urlRoomId;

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

  readCollapsedFolders();
  bindEvents();
  render();
  autoResizeInput();
  startFoldersListener();
  // 방 목록 구독은 인증 결과(관리자/방문자)가 정해진 뒤 handleAuth에서 시작한다.
  // 그래야 역할에 맞는 쿼리를 바로 쓰고, 방문자 화면이 관리자의 선택을 덮어쓰지 않는다.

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
