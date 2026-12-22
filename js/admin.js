import { db, auth } from "./firebase.js";

import {
    collection,
    getDocs,
    query,
    orderBy,
    addDoc,
    updateDoc,
    deleteDoc,
    doc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

import {
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";


// ======================
// CONSTANTS
// ======================

// 공개 페이지(js/work.js, js/diary.js)와 같은 컬렉션·필드 이름을 쓴다.
//   작품: collection "review"  { genre, title, content, createdAt }
//   일기: collection "diary"   { kind: "long" | "short", title, content, createdAt }
//         (kind가 없거나 "long"이면 긴 다이어리 트레이, "short"면 짧은 다이어리 트레이)

const DIARY_KINDS = {
    long: "긴 다이어리 (머핀)",
    short: "짧은 다이어리 (크루아상)"
};

function diaryKindOf(item) {
    return item && item.kind === "short" ? "short" : "long";
}

const GENRE_LABELS = {
    novel: "소설",
    poetry: "시",
    nonfiction: "비문학",
    etc: "기타"
};

const COLLECTIONS = {
    work: "review",
    diary: "diary"
};

const ERROR_MESSAGES = {
    "auth/invalid-email": "이메일 형식이 올바르지 않습니다.",
    "auth/missing-password": "비밀번호를 입력하세요.",
    "auth/invalid-credential": "이메일 또는 비밀번호가 올바르지 않습니다.",
    "auth/wrong-password": "이메일 또는 비밀번호가 올바르지 않습니다.",
    "auth/user-not-found": "이메일 또는 비밀번호가 올바르지 않습니다.",
    "auth/too-many-requests": "시도가 너무 많습니다. 잠시 후 다시 시도하세요.",
    "auth/network-request-failed": "네트워크 연결을 확인하세요.",
    "permission-denied": "권한이 없습니다. 다시 로그인해 주세요."
};


// ======================
// DOM
// ======================

const boot = document.getElementById("boot");

// 1단계 — 가짜 기계 확인
const stage1 = document.getElementById("stage1");
let targetWord = document.getElementById("targetWord");
const cfBox = document.getElementById("cfBox");
const cfCheck = document.getElementById("cfCheck");
const cfLabel = document.getElementById("cfLabel");
const cfResult = document.getElementById("cfResult");

// 2단계 — 로그인 UI 20종
const stage2 = document.getElementById("stage2");
const loginCollage = document.getElementById("loginCollage");
const realLoginForm = document.getElementById("realLoginForm");
const loginEmail = document.getElementById("loginEmail");
const loginPassword = document.getElementById("loginPassword");
const loginBtn = document.getElementById("loginBtn");
const loginMessage = document.getElementById("loginMessage");

const dashboard = document.getElementById("dashboard");
const userEmail = document.getElementById("userEmail");
const logoutBtn = document.getElementById("logoutBtn");

const tabs = Array.from(document.querySelectorAll(".tab"));

const panels = {
    work: document.getElementById("panelWork"),
    diary: document.getElementById("panelDiary")
};

const workForm = document.getElementById("workForm");
const workGenre = document.getElementById("workGenre");
const workTitle = document.getElementById("workTitle");
const workContent = document.getElementById("workContent");
const workSubmit = document.getElementById("workSubmit");
const workList = document.getElementById("workList");
const workCount = document.getElementById("workCount");

const diaryForm = document.getElementById("diaryForm");
const diaryKind = document.getElementById("diaryKind");
const diaryTitle = document.getElementById("diaryTitle");
const diaryTitleLabel = document.querySelector('label[for="diaryTitle"]');
const diaryContent = document.getElementById("diaryContent");
const diarySubmit = document.getElementById("diarySubmit");
const diaryList = document.getElementById("diaryList");
const diaryCount = document.getElementById("diaryCount");

const toast = document.getElementById("toast");


// ======================
// STATE
// ======================

const state = {
    work: [],
    diary: [],
    editing: { work: null, diary: null },    // 수정 중인 문서 id
    confirming: { work: null, diary: null }  // 삭제 확인 중인 문서 id
};

let signedIn = false;


// ======================
// HELPERS
// ======================

function el(tag, className, text) {
    const node = document.createElement(tag);

    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;

    return node;
}

function describeError(error) {
    if (error && error.code && ERROR_MESSAGES[error.code]) {
        return ERROR_MESSAGES[error.code];
    }

    return "오류가 발생했습니다. 잠시 후 다시 시도하세요.";
}

function formatDate(ts) {
    if (!ts) return "";

    const date = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);

    if (Number.isNaN(date.getTime())) return "";

    return date.toLocaleString("ko-KR", {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    });
}

let toastTimer = null;

function showToast(message, isError = false) {
    toast.textContent = message;
    toast.classList.toggle("error", isError);
    toast.classList.add("show");

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 2600);
}

function setBusy(button, busy, busyText, idleText) {
    button.disabled = busy;
    button.textContent = busy ? busyText : idleText;
}


// ======================
// AUTH — 1단계 · 2단계 · 대시보드
// ======================

const PRANK = {
    targetClicks: 5,
    machineCheckMs: 1200,
    humanCheckMs: 800,
    rejectRedirectMs: 1200
};

const prank = {
    clicks: 0,
    human: false,
    checking: false
};

function showView(view) {
    document.body.dataset.view = view;

    if (boot) boot.classList.add("hidden");
    stage1.classList.toggle("hidden", view !== "stage1");
    stage2.classList.toggle("hidden", view !== "stage2");
    dashboard.classList.toggle("hidden", view !== "dashboard");
}

// 체크박스 라벨을 기본값 ‘기계입니다’로 되돌린다 (비밀 통과 클릭 대상은 ‘기계’).
function setStage1MachineLabel() {
    const word = document.createElement("span");
    word.id = "targetWord";
    word.textContent = "기계";

    cfLabel.replaceChildren(word, document.createTextNode("입니다"));
    targetWord = word;
}

function resetStage1() {
    prank.clicks = 0;
    prank.human = false;
    prank.checking = false;

    setStage1MachineLabel();
    cfBox.dataset.state = "idle";
    cfCheck.disabled = false;
    cfCheck.checked = false;
    cfResult.textContent = "";
}

// 비밀 통과: 체크박스 라벨 속 ‘기계’를 5번 클릭하면 ‘사람입니다’가 된다.
cfLabel.addEventListener("click", (event) => {
    if (prank.checking || prank.human) return;
    if (event.target !== targetWord) return;

    prank.clicks += 1;

    if (prank.clicks >= PRANK.targetClicks) {
        prank.human = true;
        targetWord.textContent = "사람";
    }
});

function runStage1Check() {
    if (prank.checking) return;

    prank.checking = true;
    cfCheck.disabled = true;
    cfCheck.checked = false;

    cfBox.dataset.state = "checking";
    cfLabel.textContent = "확인 중...";
    cfResult.textContent = "";

    if (prank.human) {
        // 사람 모드: 흰 점 스피너가 끝나면 완료 문구 없이 곧바로 2단계로.
        window.setTimeout(showStage2, PRANK.humanCheckMs);
    } else {
        window.setTimeout(() => {
            cfBox.dataset.state = "rejected";
            cfLabel.textContent = "거부됨";
            cfResult.textContent = "러다이트펀치!!!!";

            window.setTimeout(() => {
                window.location.href = "./index.html";
            }, PRANK.rejectRedirectMs);
        }, PRANK.machineCheckMs);
    }
}

cfCheck.addEventListener("change", () => {
    runStage1Check();
});

function showStage2() {
    prank.checking = false;
    showView("stage2");
    window.scrollTo(0, 0);
}

// 19개 가짜 로그인: 제출하면 즉시 메인으로.
loginCollage.addEventListener("submit", (event) => {
    const card = event.target.closest(".jcard");

    if (!card || card === realLoginForm) return;

    event.preventDefault();
    window.location.href = "./index.html";
});

// 진짜 로그인 (#13 구식 국내 블로그 로그인)
realLoginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    loginMessage.textContent = "";

    const email = loginEmail.value.trim();
    const password = loginPassword.value;

    if (!email || !password) {
        loginMessage.textContent = "이메일과 비밀번호를 입력하세요.";
        return;
    }

    setBusy(loginBtn, true, "로그인 중…", "로그인");

    try {
        await signInWithEmailAndPassword(auth, email, password);
        realLoginForm.reset();
    } catch (error) {
        console.error("로그인 실패:", error);
        loginMessage.textContent = describeError(error);
    } finally {
        setBusy(loginBtn, false, "로그인 중…", "로그인");
    }
});

logoutBtn.addEventListener("click", async () => {
    logoutBtn.disabled = true;

    try {
        await signOut(auth);
    } catch (error) {
        console.error("로그아웃 실패:", error);
        showToast("로그아웃에 실패했습니다.", true);
    } finally {
        logoutBtn.disabled = false;
    }
});

onAuthStateChanged(auth, (user) => {
    signedIn = !!user;

    if (user) {
        // 이미 로그인되어 있으면 두 단계를 건너뛰고 바로 대시보드
        userEmail.textContent = user.email || "";
        loginMessage.textContent = "";

        showView("dashboard");

        loadAll();
    } else {
        resetState();
        resetStage1();
        showView("stage1");
    }
});


// ======================
// TABS
// ======================

tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
        const target = tab.dataset.tab;

        tabs.forEach((t) => {
            const active = t.dataset.tab === target;
            t.classList.toggle("active", active);
            t.setAttribute("aria-selected", String(active));
        });

        Object.entries(panels).forEach(([name, panel]) => {
            panel.classList.toggle("hidden", name !== target);
        });
    });
});


// ======================
// FIRESTORE — LOAD
// ======================

async function fetchItems(kind) {
    const q = query(
        collection(db, COLLECTIONS[kind]),
        orderBy("createdAt", "desc")
    );

    const snapshot = await getDocs(q);

    return snapshot.docs.map((d) => ({
        id: d.id,
        ...d.data()
    }));
}

function getListEl(kind) {
    return kind === "work" ? workList : diaryList;
}

function getCountEl(kind) {
    return kind === "work" ? workCount : diaryCount;
}

function resetState() {
    ["work", "diary"].forEach((kind) => {
        state[kind] = [];
        state.editing[kind] = null;
        state.confirming[kind] = null;

        getListEl(kind).innerHTML = "";
        getListEl(kind).appendChild(el("p", "empty", "불러오는 중…"));
        getCountEl(kind).textContent = "";
    });
}

async function loadAll() {
    await Promise.all([loadKind("work"), loadKind("diary")]);
}

async function loadKind(kind) {
    const list = getListEl(kind);

    list.innerHTML = "";
    list.appendChild(el("p", "empty", "불러오는 중…"));

    try {
        const items = await fetchItems(kind);

        // 그사이 로그아웃했으면 무시
        if (!signedIn) return;

        state[kind] = items;
        state.editing[kind] = null;
        state.confirming[kind] = null;

        renderList(kind);
    } catch (error) {
        console.error(`${kind} 불러오기 실패:`, error);

        list.innerHTML = "";
        list.appendChild(
            el("p", "empty error-text", "목록을 불러오지 못했습니다. " + describeError(error))
        );
        getCountEl(kind).textContent = "";
    }
}


// ======================
// RENDER LIST
// ======================

function renderList(kind) {
    const list = getListEl(kind);
    const items = state[kind];

    list.innerHTML = "";
    getCountEl(kind).textContent = `${items.length}개`;

    if (!items.length) {
        list.appendChild(
            el(
                "p",
                "empty",
                kind === "work" ? "아직 등록된 작품이 없습니다." : "아직 등록된 일기가 없습니다."
            )
        );
        return;
    }

    items.forEach((item) => {
        list.appendChild(buildItem(kind, item));
    });
}

function buildItem(kind, item) {
    const card = el("article", "item-card");

    if (state.editing[kind] === item.id) {
        card.classList.add("editing");
    }

    // 상단 메타 (분류 + 날짜)
    const meta = el("div", "item-meta");

    if (kind === "work") {
        meta.appendChild(el("span", "badge", GENRE_LABELS[item.genre] || "기타"));
    }

    if (kind === "diary") {
        const diaryKindValue = diaryKindOf(item);
        meta.appendChild(
            el("span", "badge diary-badge " + diaryKindValue, diaryKindValue === "short" ? "짧은" : "긴")
        );
    }

    meta.appendChild(el("span", "item-date", formatDate(item.createdAt)));
    card.appendChild(meta);

    if (state.editing[kind] === item.id) {
        card.appendChild(buildEditForm(kind, item));
    } else {
        card.appendChild(el("h3", "item-title", item.title || "(제목 없음)"));
        card.appendChild(el("div", "item-content", item.content || ""));
        card.appendChild(buildActions(kind, item));
    }

    return card;
}

function buildActions(kind, item) {
    const actions = el("div", "item-actions");

    // 삭제 확인 상태
    if (state.confirming[kind] === item.id) {
        actions.appendChild(el("span", "confirm-text", "정말 삭제할까요?"));

        const yesBtn = el("button", "btn danger small", "삭제");
        yesBtn.type = "button";
        yesBtn.addEventListener("click", () => handleDelete(kind, item.id, yesBtn));

        const noBtn = el("button", "btn ghost small", "취소");
        noBtn.type = "button";
        noBtn.addEventListener("click", () => {
            state.confirming[kind] = null;
            renderList(kind);
        });

        actions.append(yesBtn, noBtn);
        return actions;
    }

    const editBtn = el("button", "btn ghost small", "수정");
    editBtn.type = "button";
    editBtn.addEventListener("click", () => {
        state.editing[kind] = item.id;
        state.confirming[kind] = null;
        renderList(kind);
    });

    const deleteBtn = el("button", "btn ghost small danger-text", "삭제");
    deleteBtn.type = "button";
    deleteBtn.addEventListener("click", () => {
        state.confirming[kind] = item.id;
        state.editing[kind] = null;
        renderList(kind);
    });

    actions.append(editBtn, deleteBtn);
    return actions;
}

function buildEditForm(kind, item) {
    const form = document.createElement("form");
    form.className = "edit-form";
    form.noValidate = true;

    let genreSelect = null;
    let diaryKindSelect = null;

    if (kind === "work") {
        const genreField = el("div", "field");
        const genreLabel = el("label", null, "분류");
        const genreId = `edit-genre-${item.id}`;
        genreLabel.htmlFor = genreId;

        genreSelect = document.createElement("select");
        genreSelect.id = genreId;

        Object.entries(GENRE_LABELS).forEach(([value, text]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = text;
            if ((item.genre || "etc") === value) option.selected = true;
            genreSelect.appendChild(option);
        });

        genreField.append(genreLabel, genreSelect);
        form.appendChild(genreField);
    }

    if (kind === "diary") {
        const diaryKindField = el("div", "field");
        const diaryKindLabel = el("label", null, "트레이");
        const diaryKindId = `edit-diary-kind-${item.id}`;
        diaryKindLabel.htmlFor = diaryKindId;

        diaryKindSelect = document.createElement("select");
        diaryKindSelect.id = diaryKindId;

        Object.entries(DIARY_KINDS).forEach(([value, text]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = text;
            if (diaryKindOf(item) === value) option.selected = true;
            diaryKindSelect.appendChild(option);
        });

        diaryKindField.append(diaryKindLabel, diaryKindSelect);
        form.appendChild(diaryKindField);
    }

    // 제목
    const titleField = el("div", "field");
    const titleLabel = el("label", null, "제목");
    const titleInput = document.createElement("input");
    const titleId = `edit-title-${item.id}`;
    titleInput.id = titleId;
    titleInput.type = "text";
    titleInput.required = true;
    titleInput.value = item.title || "";
    titleLabel.htmlFor = titleId;
    titleField.append(titleLabel, titleInput);
    form.appendChild(titleField);

    // 짧은 다이어리는 제목을 비워도 된다
    if (diaryKindSelect) {
        const syncTitleField = () => {
            const isShort = diaryKindSelect.value === "short";
            titleInput.required = !isShort;
            titleLabel.textContent = isShort ? "제목 (선택)" : "제목";
        };

        diaryKindSelect.addEventListener("change", syncTitleField);
        syncTitleField();
    }

    // 내용
    const contentField = el("div", "field");
    const contentLabel = el("label", null, "내용");
    const contentInput = document.createElement("textarea");
    const contentId = `edit-content-${item.id}`;
    contentInput.id = contentId;
    contentInput.rows = kind === "diary" ? 8 : 6;
    contentInput.required = true;
    contentInput.value = item.content || "";
    contentLabel.htmlFor = contentId;
    contentField.append(contentLabel, contentInput);
    form.appendChild(contentField);

    // 버튼
    const buttons = el("div", "edit-buttons");

    const saveBtn = el("button", "btn primary small", "저장");
    saveBtn.type = "submit";

    const cancelBtn = el("button", "btn ghost small", "취소");
    cancelBtn.type = "button";
    cancelBtn.addEventListener("click", () => {
        state.editing[kind] = null;
        renderList(kind);
    });

    buttons.append(saveBtn, cancelBtn);
    form.appendChild(buttons);

    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        const title = titleInput.value.trim();
        const content = contentInput.value.trim();
        const genre = kind === "work" ? genreSelect.value : null;
        const diaryKindValue = kind === "diary" ? diaryKindSelect.value : null;

        if (kind === "work" && (!genre || !title || !content)) {
            showToast("분류, 제목, 내용을 모두 입력하세요.", true);
            return;
        }

        if (kind === "diary" && (!content || (diaryKindValue === "long" && !title))) {
            showToast(
                diaryKindValue === "long"
                    ? "제목과 내용을 모두 입력하세요."
                    : "내용을 입력하세요.",
                true
            );
            return;
        }

        setBusy(saveBtn, true, "저장 중…", "저장");

        try {
            const data = kind === "work"
                ? { genre, title, content }
                : { kind: diaryKindValue, title, content };

            await updateDoc(doc(db, COLLECTIONS[kind], item.id), data);

            state.editing[kind] = null;
            await loadKind(kind);
            showToast("수정했습니다.");
        } catch (error) {
            console.error("수정 실패:", error);
            showToast("수정에 실패했습니다. " + describeError(error), true);
            setBusy(saveBtn, false, "저장 중…", "저장");
        }
    });

    requestAnimationFrame(() => {
        const firstField = form.querySelector("input, select, textarea");
        if (firstField) firstField.focus();
    });

    return form;
}


// ======================
// CREATE
// ======================

workForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const genre = workGenre.value;
    const title = workTitle.value.trim();
    const content = workContent.value.trim();

    if (!genre || !title || !content) {
        showToast("분류, 제목, 내용을 모두 입력하세요.", true);
        return;
    }

    setBusy(workSubmit, true, "등록 중…", "등록");

    try {
        await addDoc(collection(db, COLLECTIONS.work), {
            genre,
            title,
            content,
            createdAt: serverTimestamp()
        });

        workForm.reset();
        await loadKind("work");
        showToast("작품을 등록했습니다.");
    } catch (error) {
        console.error("작품 등록 실패:", error);
        showToast("등록에 실패했습니다. " + describeError(error), true);
    } finally {
        setBusy(workSubmit, false, "등록 중…", "등록");
    }
});

function syncDiaryTitleField() {
    const isShort = diaryKind && diaryKind.value === "short";

    if (diaryTitleLabel) {
        diaryTitleLabel.textContent = isShort ? "제목 (선택)" : "제목";
    }

    if (diaryTitle) {
        diaryTitle.required = !isShort;
    }
}

if (diaryKind) {
    diaryKind.addEventListener("change", syncDiaryTitleField);
    syncDiaryTitleField();
}

diaryForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const kindValue = diaryKind && diaryKind.value === "short" ? "short" : "long";
    const title = diaryTitle.value.trim();
    const content = diaryContent.value.trim();

    if (!content || (kindValue === "long" && !title)) {
        showToast(
            kindValue === "long"
                ? "제목과 내용을 모두 입력하세요."
                : "내용을 입력하세요.",
            true
        );
        return;
    }

    setBusy(diarySubmit, true, "등록 중…", "등록");

    try {
        await addDoc(collection(db, COLLECTIONS.diary), {
            kind: kindValue,
            title,
            content,
            createdAt: serverTimestamp()
        });

        diaryForm.reset();
        syncDiaryTitleField();
        await loadKind("diary");
        showToast("일기를 등록했습니다.");
    } catch (error) {
        console.error("일기 등록 실패:", error);
        showToast("등록에 실패했습니다. " + describeError(error), true);
    } finally {
        setBusy(diarySubmit, false, "등록 중…", "등록");
    }
});


// ======================
// DELETE
// ======================

async function handleDelete(kind, id, button) {
    setBusy(button, true, "삭제 중…", "삭제");

    try {
        await deleteDoc(doc(db, COLLECTIONS[kind], id));

        state.confirming[kind] = null;
        await loadKind(kind);
        showToast("삭제했습니다.");
    } catch (error) {
        console.error("삭제 실패:", error);
        showToast("삭제에 실패했습니다. " + describeError(error), true);
        state.confirming[kind] = null;
        renderList(kind);
    }
}
