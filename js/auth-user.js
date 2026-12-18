/* ================= 全域設定、登入驗證、白名單同步、金幣經濟與排行榜 ================= */
const AUTH_WHITELIST_API = "https://script.google.com/macros/s/AKfycbw_M7IruZjeXV70lJb7CoaeRUYKsNus7-_ZsvjM_00I_ovqmo3SmJO6ZE5G54-OGP1H/exec";

const API_URLS = {
    korean: "https://script.google.com/macros/s/AKfycbxNtJt1URgct9-T_yzXowKGvHeM5l17NiwviOs8ySwIbrdWD6zfctdCCx7YpMu3P7zG/exec",
    japanese: "https://script.google.com/macros/s/AKfycbxQirnmmcIOXE3aEGSUHlJ62jvB18rLx4N6QXgN8PO53DZJGwGe1lPnNXUjjYZj01gskg/exec",
    english: ""
};

let currentUser = null;
window.currentUserData = null;

let currentConfig = {
    mode: 'shadow',
    category: localStorage.getItem('preferred_learn_category') || 'korean',
    level: '1A',
    unit_id: '1',
    lesson: '1',
    lang: localStorage.getItem('preferred_user_lang') || 'zh'
};

let rawShadowData = [], rawBlocksData = [], globalGrammarData = [], rawDialogueData = [], rawWordData = [];
let flashcardList = [], flashcardIndex = 0, flashcardPronMode = 'kr';
let questions = [], currentIndex = 0, recognition = null, isRecording = false, isToggling = false;
let selectedBlockIndices = [], blockInputMode = 'click', draggedBlockOrderIndex = null;
let isSentenceKeywordMode = false, isSentenceChallengeMode = false, challengeSessionStartTime = null;
let mediaRecorder = null, recordedAudioChunks = [], userRecordedAudioUrl = null, lastRecognizedSpeechText = "";
let chatRounds = [], chatRoundIndex = 0, chatRole = 'A', isChatChallengeMode = false, chatRoundPassed = false;
let isBubbleARevealed = false, isBubbleBRevealed = false;
let wordQuestions = [], wordIndex = 0, currentWordPronMode = 'kr_pron';
let traceQuestions = [], traceIndex = 0, currentTraceCanvas = null, currentTraceCtx = null;
let traceGuideCanvas = null, traceGuideCtx = null, traceStrokes = [], isDrawingTrace = false, currentTraceStrokeIndex = 0;
let isCurrentQuestionAnswered = false, currentChallengeScore = 0, pointsPerQuestion = 10;
let passedSubQuestions = new Set(), totalChallengeQuestions = 0;
let activeChallengeType = 'practice', challengeTimerInterval = null, challengeTimeRemaining = 300;
let pendingLesson = null, pendingMode = null;
let currentGrammarItem = null, currentDialogIndex = 0, userGrammarAnswers = [], activeBlankIndex = 0;
let typewriterTimer = null, isTypewriterTyping = false, currentFullDialogText = "";
let grammarQuizIndex = 0, isGrammarQuizSubmitted = false, grammarInputMode = 'click';
let currentRankSubTab = 'global', fireworksAnimationId = null, idleTimer = null;
const IDLE_LIMIT_MS = 90 * 1000;
let isIdlePaused = false, currentAudioInstance = null, activeSpeechUtterance = null, isStartingRecording = false;

function openModal(modalId) {
    const m = document.getElementById(modalId);
    if (m) { m.classList.add('show'); m.classList.remove('hidden'); }
}
function closeModal(modalId) {
    const m = document.getElementById(modalId);
    if (m) { m.classList.remove('show'); m.classList.add('hidden'); }
}

async function requestGAS(apiUrl, actionName = '', extraParams = '') {
    let url = new URL(apiUrl);
    if (actionName) url.searchParams.set('action', actionName);
    url.searchParams.set('t', Date.now());
    if (extraParams) {
        const clean = extraParams.startsWith('&') ? extraParams.slice(1) : extraParams;
        new URLSearchParams(clean).forEach((v, k) => url.searchParams.set(k, v));
    }
    try {
        const res = await fetch(url.toString(), { method: 'GET', redirect: 'follow' });
        if (res.ok) {
            const text = (await res.text()).trim();
            if (text.startsWith('{') || text.startsWith('[')) return JSON.parse(text);
            const match = text.match(/^[a-zA-Z0-9_]+\s*\(([\s\S]*)\)\s*;?$/);
            if (match && match[1]) return JSON.parse(match[1]);
        }
    } catch (e) {}
    return new Promise((resolve, reject) => {
        const cb = 'gas_cb_' + Date.now() + Math.floor(Math.random() * 1000);
        const script = document.createElement('script');
        window[cb] = function(data) {
            delete window[cb];
            if (document.body.contains(script)) document.body.removeChild(script);
            resolve(data);
        };
        script.onerror = function() {
            delete window[cb];
            if (document.body.contains(script)) document.body.removeChild(script);
            reject(new Error("API 連線失敗，請確認網路！"));
        };
        url.searchParams.set('prefix', cb);
        script.src = url.toString();
        document.body.appendChild(script);
    });
}

const ProgressModel = {
    loadProgress: async (uid) => {
        try {
            const doc = await db.collection("users").doc(uid).get();
            return doc.exists ? doc.data() : null;
        } catch (error) { return null; }
    },
    saveProgress: async (uid, data) => {
        try { await db.collection("users").doc(uid).set(data, { merge: true }); } catch (e) {}
    },
    updateUnitProgress: async (uid, unit, lesson) => {
        try {
            if (!window.currentUserData.unitProgress) window.currentUserData.unitProgress = {};
            window.currentUserData.unitProgress[`unit_${unit}`] = {
                maxLesson: lesson, maxStage: lesson,
                updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            };
            await db.collection("users").doc(uid).set({ "unitProgress": window.currentUserData.unitProgress }, { merge: true });
        } catch (e) {}
    }
};

function getUserCoins() {
    const c = window.currentUserData ? window.currentUserData.coins : undefined;
    return (typeof c === 'number' && isFinite(c)) ? c : 0;
}

function updateCoinDisplay() {
    const coinText = window.currentUserData ? getUserCoins() : 0;
    const el = document.getElementById('lbl-coins');
    if (el) el.innerText = coinText;
    const acctEl = document.getElementById('myaccount-coins');
    if (acctEl) acctEl.innerText = coinText;
}

function showCoinToast(message) {
    let el = document.getElementById('coin-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'coin-toast';
        el.className = 'coin-toast';
        document.body.appendChild(el);
    }
    el.innerText = message;
    el.classList.add('show');
    clearTimeout(showCoinToast._t);
    showCoinToast._t = setTimeout(() => el.classList.remove('show'), 2400);
}

async function persistCoins() {
    if (!currentUser || !window.currentUserData) return;
    try {
        await db.collection('users').doc(currentUser.uid).set({ coins: getUserCoins() }, { merge: true });
    } catch (e) {}
}

async function addCoins(amount) {
    if (!currentUser || !window.currentUserData) return;
    window.currentUserData.coins = Math.max(0, getUserCoins() + amount);
    updateCoinDisplay();
    await persistCoins();
}

async function addXP(amount) {
    if (!currentUser || !window.currentUserData) return;
    window.currentUserData.xp = (window.currentUserData.xp || 0) + amount;
    if (typeof renderUserInfo === 'function') renderUserInfo();
    try {
        await db.collection('users').doc(currentUser.uid).set({ xp: firebase.firestore.FieldValue.increment(amount) }, { merge: true });
    } catch (e) {}
}

const XP_FIRST_PASS = { practice: 15, entry: 30, timed: 55 };
const XP_REPEAT = { practice: 5, entry: 10, timed: 15 };
const XP_REPEAT_OVER_3 = { practice: 1, entry: 2, timed: 5 };
const COIN_REWARD_BY_STARS = { practice: [0, 5, 5, 10], entry: [0, 10, 10, 15], timed: [0, 15, 15, 20] };
const COIN_ENTRY_COST = { practice: 5, entry: 10, timed: 15 };
const GRAMMAR_TASK_COIN_REWARD = 5;
const DAILY_LOGIN_COINS = 100;
const DAILY_CLEAR_COIN_CAP = 40;
const DAILY_CHEST_COINS = 10;
let lastEntryCoinCost = 0;

function calcPassXp(type, priorPassCount) {
    const t = (XP_FIRST_PASS[type] !== undefined) ? type : 'practice';
    if (priorPassCount <= 0) return XP_FIRST_PASS[t];
    if (priorPassCount <= 3) return XP_REPEAT[t];
    return XP_REPEAT_OVER_3[t];
}

function calcPassCoins(type, stars) {
    const arr = COIN_REWARD_BY_STARS[type] || COIN_REWARD_BY_STARS.practice;
    return arr[Math.max(0, Math.min(3, stars))] || 0;
}

function getLocalDateString(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function verifyAndSyncUser(user, isInteractive = false) {
    try {
        const gasResult = await requestGAS(AUTH_WHITELIST_API, '', `email=${encodeURIComponent(user.email)}`);
        if (!gasResult || gasResult.status !== "success") {
            if (isInteractive && typeof hideIslandLoading === 'function') hideIslandLoading();
            alert("您不在系統白名單內或帳號已被停權！");
            await auth.signOut();
            return;
        }
        let rawLevels = gasResult.allowedLevels || [];
        if (!Array.isArray(rawLevels)) rawLevels = [String(rawLevels)];
        let unlockedLevels = rawLevels.map(l => String(l).trim().toUpperCase()).filter(Boolean);
        if (unlockedLevels.length === 0) unlockedLevels = ['0A'];
        localStorage.setItem('cached_unlocked_levels', JSON.stringify(unlockedLevels));

        const firestoreData = await ProgressModel.loadProgress(user.uid);
        if (firestoreData) {
            window.currentUserData = firestoreData;
            window.currentUserData.unlockedLevels = unlockedLevels;
            closeModal('login-modal');
            if (typeof renderUserInfo === 'function') renderUserInfo();
            if (isInteractive && typeof autoLoadCategoryData === 'function') {
                await autoLoadCategoryData(currentConfig.category, true);
                if (typeof hideIslandLoading === 'function') hideIslandLoading();
                if (typeof resumeLastPlayedProgress === 'function') resumeLastPlayedProgress();
            }
        }
    } catch (err) {
        if (isInteractive && typeof hideIslandLoading === 'function') hideIslandLoading();
    }
}

function renderUserInfo() {
    if (!window.currentUserData) return;
    const u = window.currentUserData;
    const nameEl = document.getElementById('lbl-username');
    if (nameEl) nameEl.innerText = u.displayName || "學生";
    const xpEl = document.getElementById('lbl-bolt-xp');
    if (xpEl) xpEl.innerText = u.xp || 0;
    const streakEl = document.getElementById('lbl-streak-days');
    if (streakEl) streakEl.innerText = u.streakDays || 0;
    updateCoinDisplay();
}

function handleLogout() {
    if (confirm("確定要登出系統嗎？")) {
        if (typeof clearIdleTimer === 'function') clearIdleTimer();
        auth.signOut();
        if (typeof goToStep === 'function') goToStep('step-welcome');
    }
}
