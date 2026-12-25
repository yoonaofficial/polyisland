/*
 * progress-rewards.js — 有效學習時間、成績、XP/金幣、每日任務（首屏載入）
 * 已依定案更新（2026-12-21）：
 * 1. 停用舊版 XP_FIRST_PASS，統一改用新公式（calcUnifiedChallengeXp / calcUnifiedPracticeXp）。
 * 2. 練習模式刷超過 3 次進入衰減階段，改發保底獎勵（10 / 8 / 6 XP），全地圖每日練習 XP 上限 100。
 * 3. 新增 computeChallengeAggregates，彙總 totalChallengeStars / totalChallengeXp / totalChallengeTime（每關最佳秒數加總）。
 * 4. 保留舊玩家進度、skillScore、badgeLevel 與稱號。
 */

const ACTIVE_WINDOW_MS = 15 * 1000;
const LEARNING_STEP_IDS = new Set(['step-grammar','step-quiz-blocks','step-quiz-ld-card','step-quiz-sentence-chat','step-quiz-shadow','step-quiz-trace','step-quiz-word-choice','step-quiz-word-shadow']);
const ACTIVE_PER_QUESTION_CAP_SEC = 60;
const FOCUS_PENDING_KEY_PREFIX = 'pending_focus_seconds_';

let activeSecondsThisChallenge = 0;
let questionCreditSeconds = 0;
let lastMeaningfulActionAt = 0;
let activeLastTickAt = 0;
let activeLastCheckpointAt = 0;
let pendingFocusSeconds = 0;
let pendingFocusOwnerUid = null;
let recoveredFocusUid = null;
let activeTimeIntervalId = null;
const __bestRecordCache = new Map();
let __dailyTasksRenderSignature = '';

function markMeaningfulAction() { lastMeaningfulActionAt = Date.now(); }
function onActiveQuestionChanged() {
    questionCreditSeconds = 0;
    markMeaningfulAction();
    refreshPeekCards();
    if (typeof noteQuestionAudioChanged === 'function') noteQuestionAudioChanged();
}
function persistPendingFocusLocal() {
    if (!pendingFocusOwnerUid) return;
    try {
        const key = FOCUS_PENDING_KEY_PREFIX + pendingFocusOwnerUid;
        if (pendingFocusSeconds > 0) localStorage.setItem(key, String(pendingFocusSeconds));
        else localStorage.removeItem(key);
    } catch (e) {}
}
function recoverPendingFocusLocal() {
    pendingFocusSeconds = 0;
    pendingFocusOwnerUid = currentUser ? currentUser.uid : null;
    recoveredFocusUid = currentUser ? currentUser.uid : null;
    if (currentUser) {
        try { localStorage.removeItem(FOCUS_PENDING_KEY_PREFIX + currentUser.uid); } catch (e) {}
    }
}
function isLearningScreenActive() {
    const active = document.querySelector('.step-page.active');
    return !!active && LEARNING_STEP_IDS.has(active.id) &&
        !(document.getElementById('profile-view') && !document.getElementById('profile-view').classList.contains('hidden'));
}
function creditActiveSeconds(sec) {
    questionCreditSeconds += sec;
    activeSecondsThisChallenge += sec;
}
function activeTimeTick() {
    const now = Date.now();
    const delta = Math.min(2, Math.max(0, (now - activeLastTickAt) / 1000));
    activeLastTickAt = now;
    if (!challengeSessionStartTime || isIdlePaused || document.hidden || !isLearningScreenActive()) return;
    const busyLearning = isRecording || isStartingRecording ||
        (typeof currentAudioInstance !== 'undefined' && currentAudioInstance && !currentAudioInstance.paused) ||
        ('speechSynthesis' in window && window.speechSynthesis.speaking);
    if (busyLearning) lastMeaningfulActionAt = now;
    if (now - lastMeaningfulActionAt > ACTIVE_WINDOW_MS) return;
    const room = ACTIVE_PER_QUESTION_CAP_SEC - questionCreditSeconds;
    if (room <= 0) return;
    creditActiveSeconds(Math.min(delta, room));
}
function ensureActiveTimeTracking() {
    if (activeTimeIntervalId) return;
    activeLastTickAt = Date.now();
    activeTimeIntervalId = setInterval(activeTimeTick, 1000);
}
function stopActiveTimeTracking() {
    if (!activeTimeIntervalId) return;
    clearInterval(activeTimeIntervalId);
    activeTimeIntervalId = null;
}
function startActiveTimeTracking() {
    activeSecondsThisChallenge = 0;
    questionCreditSeconds = 0;
    lastMeaningfulActionAt = Date.now();
    activeLastTickAt = Date.now();
    activeLastCheckpointAt = Date.now();
    recoverPendingFocusLocal();
    ensureActiveTimeTracking();
}
['pointerdown', 'keydown', 'input'].forEach(ev => {
    document.addEventListener(ev, markMeaningfulAction, { passive: true, capture: true });
});

async function flushFocusSeconds(amountOverride) {
    if (!currentUser || !window.currentUserData) return;
    const amount = Math.floor(amountOverride === undefined ? pendingFocusSeconds : amountOverride);
    if (amount <= 0) return;
    if (amountOverride === undefined) pendingFocusSeconds -= amount;
    const ud = window.currentUserData;
    const currentTotal = Number(ud.focusSeconds || (ud.focusHours ? ud.focusHours * 3600 : 0));
    const updatedTotal = currentTotal + amount;
    ud.focusSeconds = updatedTotal;
    ud.focusHours = Number((updatedTotal / 3600).toFixed(4));
    addDailyFocusProgress(amount);
    const formattedText = formatFocusDurationText(updatedTotal);
    setText(byId('dash-focus-hours'), formattedText);
    setText(byId('myaccount-focus-text'), formattedText);
    persistPendingFocusLocal();
    try {
        await db.collection("users").doc(currentUser.uid).set({
            focusSeconds: firebase.firestore.FieldValue.increment(amount),
            focusHours: Number((updatedTotal / 3600).toFixed(4)),
            dailyTasks: ud.dailyTasks
        }, { merge: true });
    } catch (e) {
        console.error("更新專注秒數至雲端失敗:", e);
        if (ud.dailyTasks) ud.dailyTasks.focusSeconds = Math.max(0, (ud.dailyTasks.focusSeconds || 0) - amount);
        ud.focusSeconds = currentTotal;
        ud.focusHours = Number((currentTotal / 3600).toFixed(4));
    }
}
async function recordSessionFocusTime(commit = true) {
    challengeSessionStartTime = null;
    stopActiveTimeTracking();
    const total = Math.round(activeSecondsThisChallenge);
    activeSecondsThisChallenge = 0;
    questionCreditSeconds = 0;
    if (commit && total > 0) await flushFocusSeconds(total);
    return commit ? total : 0;
}
function discardSessionFocusTime() {
    challengeSessionStartTime = null;
    stopActiveTimeTracking();
    activeSecondsThisChallenge = 0;
    questionCreditSeconds = 0;
    pendingFocusSeconds = 0;
    persistPendingFocusLocal();
}
function getModeTagText() {
    if (activeChallengeType === 'entry') return '(入門)';
    if (activeChallengeType === 'timed') return '(挑戰)';
    return '(練習)';
}
function getLocalDateString(d = new Date()) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}
async function processDailyCheckIn(user, userData) {
    const todayStr = getLocalDateString();
    let history = Array.isArray(userData.checkInHistory) ? [...userData.checkInHistory] : [];
    let lastDateStr = userData.lastCheckInDate || null;
    let streak = userData.streakDays || 0;
    if (lastDateStr === todayStr) return { streakDays: streak, checkInHistory: history };
    if (!lastDateStr) streak = 1;
    else {
        const lastDate = new Date(lastDateStr + "T00:00:00");
        const todayDate = new Date(todayStr + "T00:00:00");
        const diffDays = Math.round((todayDate - lastDate) / (1000 * 60 * 60 * 24));
        if (diffDays === 1) streak += 1;
        else if (diffDays > 1) streak = 1;
    }
    if (!history.includes(todayStr)) history.push(todayStr);
    userData.streakDays = streak;
    userData.lastCheckInDate = todayStr;
    userData.checkInHistory = history;
    userData.xp = (userData.xp || 0) + 20;
    try {
        await db.collection("users").doc(user.uid).set({
            streakDays: streak,
            lastCheckInDate: todayStr,
            checkInHistory: history,
            xp: firebase.firestore.FieldValue.increment(20)
        }, { merge: true });
    } catch (e) { console.error("更新簽到紀錄失敗:", e); }
    const milestoneCoins = getStreakMilestoneCoins(streak);
    if (milestoneCoins > 0) {
        await addCoins(milestoneCoins);
        showCoinToast(`🔥 連續學習 ${streak} 天！獎勵 +${milestoneCoins} 金幣`);
    }
    return { streakDays: streak, checkInHistory: history };
}

const ProgressModel = {
    loadProgress: async (uid) => {
        try {
            const doc = await db.collection("users").doc(uid).get();
            return doc.exists ? doc.data() : null;
        } catch (error) { console.error("載入進度失敗:", error); return null; }
    },
    saveProgress: async (uid, data) => {
        try { await db.collection("users").doc(uid).set(data, { merge: true }); }
        catch (e) { console.error("儲存失敗:", e); }
    },
    updateUnitProgress: async (uid, unit, lesson) => {
        try {
            if (!window.currentUserData.unitProgress) window.currentUserData.unitProgress = {};
            window.currentUserData.unitProgress[`unit_${unit}`] = {
                maxLesson: lesson, maxStage: lesson, updatedAt: firebase.firestore.FieldValue.serverTimestamp()
            };
            await db.collection("users").doc(uid).set({ "unitProgress": window.currentUserData.unitProgress }, { merge: true });
        } catch (e) { console.error("更新進度失敗:", e); }
    }
};

function getRecordKey(lesson, mode, chalType, unitId = null) {
    const actualUnit = unitId || currentConfig.unit_id;
    return `${currentConfig.category}_${currentConfig.level}_${actualUnit}_${lesson}_${mode}_${chalType}`;
}
function getStoredBestRecord(lesson, mode, chalType, unitId = null) {
    const key = getRecordKey(lesson, mode, chalType, unitId);
    const cacheKey = `${currentUser ? currentUser.uid : 'guest'}|${key}`;
    if (__bestRecordCache.has(cacheKey)) return __bestRecordCache.get(cacheKey);
    const userScores = (window.currentUserData && window.currentUserData.modeScores) || {};
    let record = userScores[key] || null;
    if (!record) {
        try { record = JSON.parse(localStorage.getItem(`score_${key}`) || 'null'); } catch (e) { record = null; }
    }
    __bestRecordCache.set(cacheKey, record);
    return record;
}

/* ===== 統一 XP 公式（挑戰補差額制 ＋ 練習 3 次衰減保底 ＋ 每日上限 100） ===== */
const DAILY_PRACTICE_XP_CAP = 100;

function calcUnifiedChallengeXp(N, firstMid, firstHigh, retryMid, wrongCount, stars) {
    let xp = (firstMid * 10) + (firstHigh * 20) + (retryMid * 4);
    if (wrongCount === 0 && stars >= 1) xp += (5 * N);
    if (stars === 3) xp += (8 * N);
    return xp;
}
function calcDirectChallengeXp(N, firstHigh, wrongCount, stars) {
    // 過渡：直接挑戰只考第 3 階。第 3 階首次答對沿用既有高階權重 20，
    // 並補回改版前首通也會拿到的第 2 階權重 10，避免完美一場比改版前少。
    // 重打仍由呼叫端用 bestChallengeXp 補差額，不另做公式。
    const high = Math.max(0, Number(firstHigh) || 0);
    return calcUnifiedChallengeXp(N, high, high, 0, wrongCount, stars);
}
function grantDirectChallengeXp(runXp, prevBestChallengeXp) {
    return Math.max(0, (Number(runXp) || 0) - (Number(prevBestChallengeXp) || 0));
}

function calcUnifiedPracticeXp(N, pMid, pHigh, pRetryOrHint, priorRuns) {
    let raw = 0;
    let isDecay = false;
    // 標準路線現在只考第 2 階：用首次無提示答對計一次分，不再依賴第 3 階，也不把同一題加兩次。
    const scored = Math.max(Number(pMid) || 0, Number(pHigh) || 0);
    if (priorRuns >= 3) {
        isDecay = true;
        if (scored === N) raw = 10;
        else if (scored >= Math.round(N * 0.7)) raw = 8;
        else if (scored >= Math.round(N * 0.6)) raw = 6;
        else raw = 0;
    } else {
        raw = (scored * 9) + ((Number(pRetryOrHint) || 0) * 1);
    }
    const ud = window.currentUserData || {};
    const today = getDailyResetDateString();
    if (ud.dailyPracticeXpDate !== today) {
        ud.dailyPracticeXpDate = today;
        ud.dailyPracticeXpUsed = 0;
    }
    const left = Math.max(0, DAILY_PRACTICE_XP_CAP - (ud.dailyPracticeXpUsed || 0));
    const granted = Math.min(raw, left);
    ud.dailyPracticeXpUsed = (ud.dailyPracticeXpUsed || 0) + granted;
    return { granted, raw, isDecay, usedToday: ud.dailyPracticeXpUsed };
}

// 彙總全地圖挑戰模式實力榜指標（每關只累計最佳通關秒數 bestTime）
function computeChallengeAggregates(modeScores) {
    let totalChallengeStars = 0;
    let totalChallengeXp = 0;
    let totalChallengeTime = 0;
    Object.keys(modeScores || {}).forEach(k => {
        if (!/_(ladderd|timed)$/.test(k)) return;
        const r = modeScores[k] || {};
        const stars = Number(r.stars || 0);
        totalChallengeStars += stars;
        totalChallengeXp += Number(r.bestChallengeXp || 0);
        if (stars >= 1 && Number(r.bestTime || 0) > 0) {
            totalChallengeTime += Number(r.bestTime);
        }
    });
    return { totalChallengeStars, totalChallengeXp, totalChallengeTime };
}

async function saveChallengeScoreRecord(finalScore, elapsedSeconds = null, runChallengeXp = null, starsOverride = null) {
    const starInfo = (starsOverride !== null && starsOverride !== undefined)
        ? { stars: starsOverride, label: starsOverride >= 3 ? '⭐⭐⭐' : (starsOverride === 2 ? '⭐⭐' : (starsOverride === 1 ? '⭐' : '未達成')) }
        : calculateStars(finalScore);
    const key = getRecordKey(currentConfig.lesson, currentConfig.mode, activeChallengeType);
    const existingRecord = getStoredBestRecord(currentConfig.lesson, currentConfig.mode, activeChallengeType);
    const bestScore = existingRecord ? Math.max(existingRecord.score || 0, finalScore) : finalScore;
    const bestStars = existingRecord ? Math.max(existingRecord.stars || 0, starInfo.stars) : starInfo.stars;
    const bestStarLabel = bestStars >= 3 ? '⭐⭐⭐' : (bestStars === 2 ? '⭐⭐' : (bestStars === 1 ? '⭐' : '未達成'));

    let priorPassCount = 0;
    if (existingRecord) {
        priorPassCount = Number.isFinite(existingRecord.passCount)
            ? existingRecord.passCount
            : ((existingRecord.stars >= 1) ? 1 : 0);
    }
    const priorTotalRuns = existingRecord ? (Number(existingRecord.totalRuns) || priorPassCount) : 0;
    const prevBestChallengeXp = existingRecord ? Number(existingRecord.bestChallengeXp || 0) : 0;
    const newBestChallengeXp = (runChallengeXp !== null && runChallengeXp !== undefined)
        ? Math.max(prevBestChallengeXp, runChallengeXp)
        : prevBestChallengeXp;

    let bestTime = existingRecord ? (existingRecord.bestTime || null) : null;
    if (starInfo.stars >= 1 && elapsedSeconds !== null && elapsedSeconds > 0) {
        if (bestTime === null || elapsedSeconds < bestTime) bestTime = elapsedSeconds;
    }

    const recordData = {
        score: bestScore,
        stars: bestStars,
        starLabel: bestStarLabel,
        lastScore: finalScore,
        bestTime: bestTime,
        lastTime: (starInfo.stars >= 1) ? elapsedSeconds : null,
        passCount: priorPassCount + (starInfo.stars >= 1 ? 1 : 0),
        totalRuns: priorTotalRuns + 1,
        bestChallengeXp: newBestChallengeXp,
        updatedAt: Date.now()
    };

    localStorage.setItem(`score_${key}`, JSON.stringify(recordData));
    __bestRecordCache.set(`${currentUser ? currentUser.uid : 'guest'}|${key}`, recordData);
    bumpRoadmapVersion();

    if (!window.currentUserData.modeScores) window.currentUserData.modeScores = {};
    window.currentUserData.modeScores[key] = recordData;

    const agg = computeChallengeAggregates(window.currentUserData.modeScores);
    window.currentUserData.totalChallengeStars = agg.totalChallengeStars;
    window.currentUserData.totalChallengeXp = agg.totalChallengeXp;
    window.currentUserData.totalChallengeTime = agg.totalChallengeTime;

    if (currentUser) {
        try {
            await db.collection("users").doc(currentUser.uid).set({
                modeScores: { [key]: recordData },
                totalChallengeStars: agg.totalChallengeStars,
                totalChallengeXp: agg.totalChallengeXp,
                totalChallengeTime: agg.totalChallengeTime
            }, { merge: true });
        } catch (e) { console.error("儲存成績至雲端失敗:", e); }
    }

    return { finalScore, starInfo, bestScore, bestStarLabel, bestTime, elapsedSeconds, priorPassCount, priorTotalRuns, prevBestChallengeXp, newBestChallengeXp };
}

async function fetchGlobalBestTime(recordKey) {
    try {
        const fp = new firebase.firestore.FieldPath('modeScores', recordKey, 'bestTime');
        const queryPromise = db.collection('users').where(fp, '>', 0).orderBy(fp, 'asc').limit(1).get();
        const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000));
        const snap = await Promise.race([queryPromise, timeoutPromise]);
        if (!snap || snap.empty) return null;
        const doc = snap.docs[0];
        const time = Number(doc.get(fp));
        if (!(time > 0)) return null;
        return { time: time, name: doc.get('displayName') || '學生', isMine: !!(currentUser && doc.id === currentUser.uid) };
    } catch (e) { console.warn("取得全站最快時間失敗:", e); return null; }
}

/* ===== 金幣規則 ===== */
const COIN_REWARD_BY_STARS = { practice: [0, 20, 30, 50], entry: [0, 30, 50, 80], timed: [0, 50, 80, 120], ladder: [0, 50, 80, 120], ladderd: [0, 80, 120, 180] };
const COIN_ENTRY_COST   = { practice: 0, entry: 0, timed: 0, ladder: 0, ladderd: 0 };
const STARTING_COINS = 100;
const GRAMMAR_TASK_COIN_REWARD = 50;
// 金幣 V2（起始 100、舊餘額 ×10）於 2026-12-20 00:03:18 +08:00 上線。
const COIN_ECONOMY_V2_CUTOVER_MS = Date.parse('2026-12-20T00:03:18+08:00');
let lastEntryCoinCost = 0;
const __settlementLocks = new Set();

function showCoinToast(message) {
    let el = byId('coin-toast');
    if (!el) { el = document.createElement('div'); el.id = 'coin-toast'; el.className = 'coin-toast'; document.body.appendChild(el); }
    setText(el, message);
    setClass(el, 'show', true);
    clearTimeout(showCoinToast._t);
    showCoinToast._t = setTimeout(() => setClass(el, 'show', false), 2400);
}
function calcPassCoins(type, stars, priorPassCount) {
    if (stars < 1) return 0;
    if (priorPassCount > 0) return 10;
    const arr = COIN_REWARD_BY_STARS[type] || COIN_REWARD_BY_STARS.practice;
    return arr[Math.max(0, Math.min(3, stars))] || 0;
}
function readTimestampMs(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'number' && isFinite(value)) return value;
    if (typeof value === 'string') {
        const parsed = Date.parse(value);
        return isFinite(parsed) ? parsed : null;
    }
    if (typeof value.toMillis === 'function') {
        try { return value.toMillis(); } catch (e) { return null; }
    }
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    return null;
}
function readAccountCreatedAtMs(ud, authUser) {
    const fromDoc = readTimestampMs(ud && (ud.createdAt || ud.createdAtMs));
    if (fromDoc != null) return fromDoc;
    const meta = authUser && authUser.metadata && authUser.metadata.creationTime;
    return readTimestampMs(meta);
}
function isLegacyCoinAccount(ud, createdAtMs) {
    if (!ud || ud.coinEconomyV2) return false;
    if (createdAtMs == null) return false;
    return createdAtMs < COIN_ECONOMY_V2_CUTOVER_MS;
}
function computeCoinEconomyMigration(ud, createdAtMs) {
    if (!ud) return { changed: false, coins: STARTING_COINS, coinEconomyV2: 1, multiplied: false, legacy: false };
    if (ud.coinEconomyV2) {
        const coins = (typeof ud.coins === 'number' && isFinite(ud.coins)) ? ud.coins : STARTING_COINS;
        return { changed: false, coins: coins, coinEconomyV2: 1, multiplied: false, legacy: false };
    }
    const coinsMissing = typeof ud.coins !== 'number' || !isFinite(ud.coins);
    const legacy = isLegacyCoinAccount(ud, createdAtMs);
    let coins = coinsMissing ? STARTING_COINS : ud.coins;
    let multiplied = false;
    if (legacy && !coinsMissing) {
        coins = ud.coins * 10;
        multiplied = true;
    }
    return { changed: true, coins: coins, coinEconomyV2: 1, multiplied: multiplied, legacy: legacy };
}
function beginExclusiveSettlement(kind, runId) {
    const key = `${kind || 'settle'}:${runId || window.__challengeRunId || 'none'}`;
    if (__settlementLocks.has(key)) return false;
    __settlementLocks.add(key);
    return true;
}
function resetExclusiveSettlements() {
    [...__settlementLocks].forEach(key => {
        if (key.startsWith('challenge:') || key.startsWith('grammar:')) __settlementLocks.delete(key);
    });
}
function buildNewAccountEconomyFields() {
    return {
        coins: STARTING_COINS,
        coinEconomyV2: 1,
        skillV2: 1,
        skillScore: 100,
        hearts: 3,
        heartUpdatedAt: Date.now(),
        createdAt: Date.now()
    };
}
async function ensureCoinEconomyMigration() {
    const ud = window.currentUserData;
    if (!ud) return;
    if (!ud.skillV2) {
        ud.skillV2 = 1;
        if (typeof ud.skillScore === 'number' && ud.skillScore >= 1000) ud.skillScore -= 900;
        if (typeof ud.skillScore !== 'number') {
            ud.skillByLesson = ud.skillByLesson || {};
            let backfill = 0;
            const summaries = ud.lessonSummary || {};
            Object.keys(summaries).forEach(key => {
                const sm = summaries[key] || {};
                const ratio = sm.total ? Math.min(1, (sm.mastered || 0) / sm.total) : 0;
                const gain = Math.round(ratio * 30);
                if (gain > 0) { ud.skillByLesson[key] = gain; backfill += gain; }
            });
            (ud.completedLessons || []).forEach(key => {
                if (!summaries[key] && !ud.skillByLesson[key]) { ud.skillByLesson[key] = 20; backfill += 20; }
            });
            ud.skillScore = 100 + backfill;
        }
        ud.badgeLevel = computeBadgeLevel(ud);
        if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set({ skillScore: getSkillScore(ud), skillV2: 1, skillByLesson: ud.skillByLesson || {}, badgeLevel: ud.badgeLevel }, { merge: true }); } catch (e) {} }
    }
    if (!ud.coinEconomyV2) {
        const createdAtMs = readAccountCreatedAtMs(ud, typeof currentUser !== 'undefined' ? currentUser : null);
        const plan = computeCoinEconomyMigration(ud, createdAtMs);
        ud.coinEconomyV2 = 1;
        ud.coins = plan.coins;
        updateCoinDisplay();
        if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set({ coins: ud.coins, coinEconomyV2: 1 }, { merge: true }); } catch (e) { console.warn('金幣遷移同步失敗', e); } }
    }
    // 若舊帳號尚未彙總挑戰榜欄位，自動補算一次
    if (ud.modeScores && typeof ud.totalChallengeStars !== 'number') {
        const agg = computeChallengeAggregates(ud.modeScores);
        ud.totalChallengeStars = agg.totalChallengeStars;
        ud.totalChallengeXp = agg.totalChallengeXp;
        ud.totalChallengeTime = agg.totalChallengeTime;
        if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set(agg, { merge: true }); } catch (e) {} }
    }
}
function getSkillScore(data) { const v = data && data.skillScore; return (typeof v === 'number' && isFinite(v)) ? Math.round(v) : 100; }
function computeBadgeLevel(data) {
    const level = (data && (data.level || (data.unlockedLevels && data.unlockedLevels[0]))) || '1A';
    const score = getSkillScore(data);
    const started = data && ((data.skillByLesson && Object.keys(data.skillByLesson).length) || (data.completedLessons && data.completedLessons.length));
    const step = !started ? 0 : Math.max(1, Math.min(10, 1 + Math.floor(Math.max(0, score - 100) / 400)));
    return `${level}-${step}`;
}
async function applySkillScore(delta) {
    const ud = window.currentUserData;
    if (!ud || !delta) return getSkillScore(ud);
    ud.skillScore = Math.max(0, getSkillScore(ud) + Math.round(delta));
    const badge = computeBadgeLevel(ud);
    if (badge) ud.badgeLevel = badge;
    if (currentUser) { try { await db.collection('users').doc(currentUser.uid).set({ skillScore: ud.skillScore, badgeLevel: ud.badgeLevel || null }, { merge: true }); } catch (e) { console.warn('實力分同步失敗', e); } }
    return ud.skillScore;
}
function getUserCoins() { const c = window.currentUserData ? window.currentUserData.coins : undefined; return (typeof c === 'number' && isFinite(c)) ? c : STARTING_COINS; }
function updateCoinDisplay() {
    const coinText = window.currentUserData ? getUserCoins() : 0;
    setText(byId('lbl-coins'), coinText);
    setText(byId('myaccount-coins'), coinText);
    if (typeof updateHeartDisplay === 'function') updateHeartDisplay();
}
async function persistCoins() {
    if (!currentUser || !window.currentUserData) return;
    try { await db.collection('users').doc(currentUser.uid).set({ coins: getUserCoins() }, { merge: true }); }
    catch (e) { console.error("更新金幣失敗:", e); showCoinToast("⚠️ 金幣同步雲端失敗，請檢查網路或資料庫權限"); }
}
async function addCoins(amount) {
    if (!currentUser || !window.currentUserData) return;
    window.currentUserData.coins = Math.max(0, getUserCoins() + amount);
    updateCoinDisplay();
    await persistCoins();
}

const HEART_MAX = 3;
const HEART_LOGIN = 3;
const HEART_REGEN_MS = 60 * 60 * 1000;
const HEART_PRICE = 1200;
const HEART_FULL_PRICE = 4500;
const HEART_SEND_DAILY_MAX = 5;
const HEART_RECEIVE_DAILY_MAX = 3;
const __heartActionLocks = new Set();
function beginHeartAction(key) {
    if (__heartActionLocks.has(key)) return false;
    __heartActionLocks.add(key);
    return true;
}
function endHeartAction(key) { __heartActionLocks.delete(key); }
function getHearts() {
    const ud = window.currentUserData;
    if (!ud) return HEART_LOGIN;
    if (typeof ud.hearts !== 'number') { ud.hearts = HEART_LOGIN; ud.heartUpdatedAt = Date.now(); }
    if (ud.hearts > HEART_MAX) { ud.hearts = HEART_MAX; persistHearts(); }
    if (ud.hearts < HEART_MAX && ud.heartUpdatedAt) {
        const gained = Math.floor((Date.now() - ud.heartUpdatedAt) / HEART_REGEN_MS);
        if (gained > 0) {
            ud.hearts = Math.min(HEART_MAX, ud.hearts + gained);
            ud.heartUpdatedAt = ud.hearts >= HEART_MAX ? Date.now() : ud.heartUpdatedAt + gained * HEART_REGEN_MS;
            persistHearts();
        }
    }
    return Math.max(0, Math.min(HEART_MAX, ud.hearts));
}
function canAskFriendsForHeart() {
    return !!(currentUser && window.currentUserData) && getHearts() === 0;
}
function updateHeartDisplay() {
    const loggedIn = !!(currentUser && window.currentUserData);
    const hearts = loggedIn ? getHearts() : HEART_LOGIN;
    setText(byId('lbl-hearts'), hearts);
    setText(byId('heart-help-count'), hearts);
    setText(byId('heart-help-max'), HEART_MAX);
    const icon = byId('lbl-heart-icon');
    if (icon) icon.style.color = (loggedIn && hearts <= 0) ? '#94a3b8' : '#ef4444';
    const prompt = byId('heart-short-prompt');
    if (prompt) prompt.style.display = (loggedIn && hearts === 0) ? 'block' : 'none';
    const askSection = byId('heart-section-ask');
    if (askSection) askSection.style.display = (loggedIn && hearts === 0) ? 'block' : 'none';
}
async function persistHearts() {
    if (!currentUser || !window.currentUserData) return;
    try { await db.collection('users').doc(currentUser.uid).set({ hearts: getHearts(), heartUpdatedAt: window.currentUserData.heartUpdatedAt || Date.now() }, { merge: true }); } catch (e) { console.error('愛心同步失敗', e); }
}
async function setHearts(n) {
    if (!window.currentUserData) return;
    window.currentUserData.hearts = Math.max(0, Math.min(HEART_MAX, n));
    window.currentUserData.heartUpdatedAt = Date.now();
    updateHeartDisplay();
    await persistHearts();
}
async function consumeHeartForDirectFail() { const h = getHearts(); if (h > 0) await setHearts(h - 1); return getHearts(); }
async function buyHeartWithCoins() {
    if (!requireLoggedInForHearts()) return;
    if (!confirm('用 1,200 金幣補 1 顆愛心？')) return;
    if (getHearts() >= HEART_MAX) { showCoinToast('愛心已滿'); return; }
    if (getUserCoins() < HEART_PRICE) { showCoinToast('金幣不足，向朋友求助更快'); return; }
    await addCoins(-HEART_PRICE); await setHearts(getHearts() + 1); openHeartHelpModal();
}
async function buyHeartsFullWithCoins() {
    if (!requireLoggedInForHearts()) return;
    if (!confirm('用 4,500 金幣補滿愛心？')) return;
    if (getHearts() >= HEART_MAX) { showCoinToast('愛心已滿'); return; }
    if (getUserCoins() < HEART_FULL_PRICE) { showCoinToast('金幣不足，向朋友求助更快'); return; }
    await addCoins(-HEART_FULL_PRICE); await setHearts(HEART_MAX); openHeartHelpModal();
}
function getShields() { return (window.currentUserData && window.currentUserData.shields) || 0; }
function getStarBadges() { return 0; }
async function persistEconomyExtras() {
    // 護盾與星徽已下架；既有欄位保留不讀寫，避免對正式資料做破壞性遷移。
}
async function buyShieldWithCoins() {
    showCoinToast('容錯護盾已停止販售');
}
function toggleStarBadgeExchange() {}
async function exchangeStarBadges() {
    showCoinToast('星徽已下架，無法再兌換');
}
async function awardStarBadge() {}
function requireLoggedInForHearts() {
    return !!(currentUser && window.currentUserData);
}
function heartEsc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function getHeartGiftDayState() {
    const ud = window.currentUserData;
    if (!ud) return { date: '', sent: 0, received: 0 };
    const today = getDailyResetDateString();
    if (ud.heartGiftDate !== today) {
        ud.heartGiftDate = today;
        ud.heartsSentToday = 0;
        ud.heartsReceivedToday = 0;
    }
    return { date: today, sent: Number(ud.heartsSentToday) || 0, received: Number(ud.heartsReceivedToday) || 0 };
}
async function persistHeartGiftDayState() {
    if (!currentUser || !window.currentUserData) return;
    const st = getHeartGiftDayState();
    try {
        await db.collection('users').doc(currentUser.uid).set({
            heartGiftDate: st.date,
            heartsSentToday: st.sent,
            heartsReceivedToday: st.received,
            heartsSent: window.currentUserData.heartsSent || 0
        }, { merge: true });
    } catch (e) { console.warn('愛心每日次數同步失敗', e); }
}
function isRegisteredFriendEmail(email) {
    const friends = ((window.currentUserData && window.currentUserData.friends) || []).map(e => String(e).toLowerCase());
    return friends.includes(String(email || '').toLowerCase());
}
async function lookupFriendUser(email) {
    const raw = String(email || '').trim();
    let snap = await db.collection('users').where('email', '==', raw).limit(1).get();
    if (snap.empty && raw.toLowerCase() !== raw) {
        snap = await db.collection('users').where('email', '==', raw.toLowerCase()).limit(1).get();
    }
    if (snap.empty) return null;
    return { uid: snap.docs[0].id, data: snap.docs[0].data() || {} };
}
function renderHeartFriendEmpty() {
    return '<div style="text-align:center;color:#94a3b8;font-weight:800;padding:10px;line-height:1.7;">還沒有好友<br>加好友就能互送愛心</div>';
}
function renderHeartAskList(friends) {
    if (!canAskFriendsForHeart()) return '';
    if (!friends.length) return renderHeartFriendEmpty();
    return friends.map(email => {
        const safe = heartEsc(email);
        const jsEmail = String(email).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        return `<div style="border:2px solid #fecaca;border-radius:14px;padding:10px;display:flex;flex-direction:column;gap:8px;">
            <div style="font-weight:800;color:#1e293b;font-size:0.86rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${safe}</div>
            <button class="btn-3d btn-3d-primary" style="width:100%;padding:10px 12px;" onclick="requestHeartFromFriend('${jsEmail}')">向這位好友求助</button>
        </div>`;
    }).join('');
}
function renderHeartSendList(friends) {
    if (!friends.length) return renderHeartFriendEmpty();
    return friends.map(email => {
        const safe = heartEsc(email);
        const jsEmail = String(email).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
        return `<div style="border:2px solid #e2e8f0;border-radius:14px;padding:10px;display:flex;align-items:center;gap:8px;">
            <div style="flex:1;min-width:0;font-weight:800;color:#1e293b;font-size:0.86rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${safe}</div>
            <button class="btn-3d btn-3d-secondary" style="padding:10px 12px;white-space:nowrap;" onclick="sendHeartToFriend('${jsEmail}')">送愛心</button>
        </div>`;
    }).join('');
}
function renderHeartFriendSections() {
    const friends = (window.currentUserData && window.currentUserData.friends) || [];
    const askList = byId('heart-ask-list');
    const sendList = byId('heart-send-list');
    if (askList) askList.innerHTML = renderHeartAskList(friends);
    if (sendList) sendList.innerHTML = renderHeartSendList(friends);
}
async function openHeartHelpModal(focusSection) {
    if (!requireLoggedInForHearts()) return;
    updateHeartDisplay();
    const day = getHeartGiftDayState();
    setText(byId('heart-gift-quota'), `今日已送 ${day.sent} / ${HEART_SEND_DAILY_MAX}｜已領 ${day.received} / ${HEART_RECEIVE_DAILY_MAX}`);
    renderHeartFriendSections();
    const giftBox = byId('heart-incoming-gifts');
    const requestBox = byId('heart-incoming-requests');
    if (giftBox && !giftBox.innerHTML) giftBox.innerHTML = '<div style="color:#94a3b8;font-weight:800;font-size:0.82rem;padding:4px 0 2px;">目前沒有待領取的愛心</div>';
    if (requestBox && !requestBox.innerHTML) requestBox.innerHTML = '<div style="color:#94a3b8;font-weight:800;font-size:0.82rem;padding:4px 0 2px;">目前沒有好友求助</div>';
    openModal('modal-heart-help');
    await refreshHeartInbox();
    const focusId = (focusSection === 'ask' && canAskFriendsForHeart()) ? 'heart-section-ask' : '';
    const focusEl = focusId ? byId(focusId) : null;
    if (focusEl && typeof focusEl.scrollIntoView === 'function') focusEl.scrollIntoView({ block: 'start' });
}
async function refreshHeartInbox() {
    if (!currentUser) return;
    const incomingBox = byId('heart-incoming-requests');
    const giftBox = byId('heart-incoming-gifts');
    try {
        const reqSnap = await db.collection('heartRequests').where('toUid', '==', currentUser.uid).where('status', '==', 'pending').get();
        const requests = [];
        reqSnap.forEach(doc => requests.push({ id: doc.id, ...(doc.data() || {}) }));
        if (incomingBox) {
            incomingBox.innerHTML = requests.length ? requests.map(req => `
                <div style="border:2px solid #fecaca;background:#fff1f2;border-radius:14px;padding:10px;text-align:left;">
                    <div style="font-weight:800;color:#1e293b;margin-bottom:8px;">${heartEsc(req.fromName || '朋友')} 向你求助 1 顆愛心</div>
                    <div style="display:flex;gap:8px;">
                        <button class="btn-3d btn-3d-primary" style="flex:1;padding:10px;" onclick="answerHeartRequest('${heartEsc(req.id)}', true)">送出愛心</button>
                        <button class="btn-3d btn-3d-secondary" style="flex:1;padding:10px;" onclick="answerHeartRequest('${heartEsc(req.id)}', false)">先不要</button>
                    </div>
                </div>`).join('') : '<div style="color:#94a3b8;font-weight:800;font-size:0.82rem;padding:4px 0 2px;">目前沒有好友求助</div>';
        }
    } catch (e) {
        console.warn('讀取愛心請求失敗', e);
        if (incomingBox && !incomingBox.innerHTML) incomingBox.innerHTML = '<div style="color:#94a3b8;font-weight:800;font-size:0.82rem;padding:4px 0 2px;">目前沒有好友求助</div>';
    }
    try {
        const giftSnap = await db.collection('heartGifts').where('toUid', '==', currentUser.uid).where('status', '==', 'pending_claim').get();
        const gifts = [];
        giftSnap.forEach(doc => gifts.push({ id: doc.id, ...(doc.data() || {}) }));
        if (giftBox) {
            giftBox.innerHTML = gifts.length ? gifts.map(gift => `
                <div style="border:2px solid #bbf7d0;background:#f0fdf4;border-radius:14px;padding:10px;text-align:left;">
                    <div style="font-weight:800;color:#1e293b;margin-bottom:8px;">${heartEsc(gift.fromName || '朋友')} 送你 1 顆愛心</div>
                    <button class="btn-3d btn-3d-primary" style="width:100%;padding:10px;" onclick="claimHeartGift('${heartEsc(gift.id)}')">確認領取</button>
                </div>`).join('') : '<div style="color:#94a3b8;font-weight:800;font-size:0.82rem;padding:4px 0 2px;">目前沒有待領取的愛心</div>';
        }
    } catch (e) {
        console.warn('讀取待領愛心失敗', e);
        if (giftBox && !giftBox.innerHTML) giftBox.innerHTML = '<div style="color:#94a3b8;font-weight:800;font-size:0.82rem;padding:4px 0 2px;">目前沒有待領取的愛心</div>';
    }
}
async function checkHeartRequests() {
    if (!currentUser || !window.currentUserData) return;
    try {
        const reqSnap = await db.collection('heartRequests').where('toUid', '==', currentUser.uid).where('status', '==', 'pending').limit(1).get();
        const giftSnap = await db.collection('heartGifts').where('toUid', '==', currentUser.uid).where('status', '==', 'pending_claim').limit(1).get();
        if (!reqSnap.empty || !giftSnap.empty) showCoinToast('有愛心請求或禮物，點上方愛心查看');
    } catch (e) { console.warn('檢查愛心請求失敗', e); }
}
async function requestHeartFromFriend(email) {
    if (!requireLoggedInForHearts()) return;
    if (!canAskFriendsForHeart()) { showCoinToast('愛心用完時才能向好友求助'); return; }
    if (!isRegisteredFriendEmail(email)) { showCoinToast('只能向已加入的好友求助'); return; }
    const askKey = `ask:${getDailyResetDateString()}:${email}`;
    if (!beginHeartAction(askKey)) return;
    try {
        if (!canAskFriendsForHeart()) { showCoinToast('愛心用完時才能向好友求助'); return; }
        const friend = await lookupFriendUser(email);
        if (!friend) { showCoinToast('找不到這位好友'); return; }
        if (!isRegisteredFriendEmail(friend.data.email || email)) { showCoinToast('只能向已加入的好友求助'); return; }
        if (!canAskFriendsForHeart()) { showCoinToast('愛心用完時才能向好友求助'); return; }
        const today = getDailyResetDateString();
        const ref = db.collection('heartRequests').doc(`${currentUser.uid}_${friend.uid}_${today}`);
        const existing = await ref.get();
        if (existing.exists) {
            const status = (existing.data() || {}).status;
            if (status === 'pending') { showCoinToast('今天已向這位好友求助過'); return; }
            showCoinToast('今天這筆求助已處理過'); return;
        }
        if (!canAskFriendsForHeart()) { showCoinToast('愛心用完時才能向好友求助'); return; }
        await ref.set({
            fromUid: currentUser.uid, fromEmail: currentUser.email, fromName: window.currentUserData.displayName || '一位學生',
            toUid: friend.uid, toEmail: email, status: 'pending', date: today, createdAt: Date.now(),
            requesterHearts: getHearts()
        });
        showCoinToast('已送出愛心請求');
    } catch (e) { console.error(e); showCoinToast('送出失敗，請確認網路與資料庫權限'); }
    finally { endHeartAction(askKey); }
}
async function sendHeartToFriend(email, requestId) {
    if (!requireLoggedInForHearts()) return false;
    if (!isRegisteredFriendEmail(email) && !requestId) { showCoinToast('只能送愛心給已加入的好友'); return false; }
    const day = getHeartGiftDayState();
    if (day.sent >= HEART_SEND_DAILY_MAX) { showCoinToast(`今天最多送 ${HEART_SEND_DAILY_MAX} 顆愛心`); return false; }
    const sendKey = `send:${day.date}:${email}:${requestId || 'direct'}`;
    if (!beginHeartAction(sendKey)) return false;
    try {
        const friend = await lookupFriendUser(email);
        if (!friend) { showCoinToast('找不到這位好友'); return false; }
        if (!requestId && !isRegisteredFriendEmail(friend.data.email || email)) { showCoinToast('只能送愛心給已加入的好友'); return false; }
        const giftId = requestId ? `gift_${requestId}` : `gift_${currentUser.uid}_${friend.uid}_${day.date}_${day.sent + 1}`;
        const giftRef = db.collection('heartGifts').doc(giftId);
        const existing = await giftRef.get();
        if (existing.exists) { showCoinToast('這顆愛心已送出'); return false; }
        await giftRef.set({
            fromUid: currentUser.uid, fromEmail: currentUser.email, fromName: window.currentUserData.displayName || '一位學生',
            toUid: friend.uid, toEmail: email, status: 'pending_claim', date: day.date,
            requestId: requestId || '', createdAt: Date.now()
        });
        window.currentUserData.heartsSentToday = day.sent + 1;
        window.currentUserData.heartsSent = (Number(window.currentUserData.heartsSent) || 0) + 1;
        await persistHeartGiftDayState();
        showCoinToast('愛心已送出，等待對方確認領取');
        return true;
    } catch (e) { console.error(e); showCoinToast('送出失敗，請確認網路與資料庫權限'); return false; }
    finally { endHeartAction(sendKey); }
}
async function answerHeartRequest(requestId, accept) {
    if (!requireLoggedInForHearts()) return;
    const answerKey = `answer:${requestId}`;
    if (!beginHeartAction(answerKey)) return;
    try {
        const ref = db.collection('heartRequests').doc(requestId);
        const snap = await ref.get();
        if (!snap.exists) return;
        const req = snap.data() || {};
        if (req.toUid !== currentUser.uid || req.status !== 'pending') { showCoinToast('這筆請求已處理過'); return; }
        if (!accept) {
            await ref.set({ status: 'declined', declinedAt: Date.now() }, { merge: true });
            showCoinToast('已略過這筆求助');
            await refreshHeartInbox();
            return;
        }
        const sent = await sendHeartToFriend(req.fromEmail, requestId);
        if (sent) await ref.set({ status: 'fulfilled', fulfilledAt: Date.now() }, { merge: true });
        await refreshHeartInbox();
        openHeartHelpModal();
    } catch (e) { console.error(e); showCoinToast('處理求助失敗'); }
    finally { endHeartAction(answerKey); }
}
async function claimHeartGift(giftId) {
    if (!requireLoggedInForHearts()) return;
    const claimKey = `claim:${giftId}`;
    if (!beginHeartAction(claimKey)) return;
    const day = getHeartGiftDayState();
    try {
        if (day.received >= HEART_RECEIVE_DAILY_MAX) { showCoinToast(`今天最多領 ${HEART_RECEIVE_DAILY_MAX} 顆愛心`); return; }
        if (getHearts() >= HEART_MAX) { showCoinToast('愛心已滿，先用掉再領'); return; }
        const giftRef = db.collection('heartGifts').doc(giftId);
        const userRef = db.collection('users').doc(currentUser.uid);
        let claimed = false;
        if (typeof db.runTransaction === 'function') {
            claimed = await db.runTransaction(async (tx) => {
                const giftSnap = await tx.get(giftRef);
                if (!giftSnap.exists) return false;
                const gift = giftSnap.data() || {};
                if (gift.toUid !== currentUser.uid || gift.status !== 'pending_claim') return false;
                const userSnap = await tx.get(userRef);
                const userData = userSnap.exists ? (userSnap.data() || {}) : {};
                const today = getDailyResetDateString();
                const received = (userData.heartGiftDate === today) ? (Number(userData.heartsReceivedToday) || 0) : 0;
                if (received >= HEART_RECEIVE_DAILY_MAX) return false;
                const heartsNow = (typeof userData.hearts === 'number') ? userData.hearts : getHearts();
                if (heartsNow >= HEART_MAX) return false;
                tx.set(giftRef, { status: 'claimed', claimedAt: Date.now() }, { merge: true });
                tx.set(userRef, {
                    hearts: Math.min(HEART_MAX, heartsNow + 1),
                    heartUpdatedAt: Date.now(),
                    heartGiftDate: today,
                    heartsReceivedToday: received + 1
                }, { merge: true });
                return true;
            });
        } else {
            const giftSnap = await giftRef.get();
            const gift = giftSnap.exists ? (giftSnap.data() || {}) : {};
            if (gift.toUid === currentUser.uid && gift.status === 'pending_claim') {
                await giftRef.set({ status: 'claimed', claimedAt: Date.now() }, { merge: true });
                claimed = true;
            }
        }
        if (!claimed) { showCoinToast('這顆愛心已領過或目前無法領取'); return; }
        const heartsNow = (typeof window.currentUserData.hearts === 'number') ? window.currentUserData.hearts : HEART_LOGIN;
        window.currentUserData.hearts = Math.min(HEART_MAX, heartsNow + 1);
        window.currentUserData.heartUpdatedAt = Date.now();
        window.currentUserData.heartGiftDate = day.date;
        window.currentUserData.heartsReceivedToday = day.received + 1;
        updateHeartDisplay();
        showCoinToast('已領取 1 顆愛心');
        await refreshHeartInbox();
        openHeartHelpModal();
    } catch (e) { console.error(e); showCoinToast('領取失敗，請確認網路與資料庫權限'); }
    finally { endHeartAction(claimKey); }
}

let pendingEntryPayment = null;
const ENTRY_MODE_NAMES = { practice: '練習模式', entry: '入門模式', timed: '挑戰模式', ladder: '關卡挑戰', ladderd: '關卡挑戰' };
function requestEntryPayment(type, onProceed) {
    if (!currentUser || !window.currentUserData) { onProceed(); return; }
    const cost = COIN_ENTRY_COST[type] || 0;
    if (cost <= 0) { onProceed(); return; }
    const have = getUserCoins(); const enough = have >= cost;
    pendingEntryPayment = { type: type, onProceed: onProceed };
    byId('lbl-coin-confirm-title').innerText = `進入${ENTRY_MODE_NAMES[type] || '關卡'}`;
    byId('lbl-coin-confirm-cost').innerText = `-${cost} 金幣`;
    byId('lbl-coin-confirm-detail').innerText = enough ? `目前持有 ${have} 金幣，進入後剩餘 ${have - cost} 金幣` : `目前只有 ${have} 金幣，還差 ${cost - have} 金幣\n完成每日任務或關卡任務就能賺金幣！`;
    byId('lbl-coin-confirm-detail').style.whiteSpace = 'pre-line';
    byId('btn-coin-confirm-ok').style.display = enough ? 'block' : 'none';
    byId('btn-coin-confirm-tasks').style.display = enough ? 'none' : 'block';
    openModal('modal-coin-confirm');
}
function confirmEntryPayment() {
    const pend = pendingEntryPayment; if (!pend) return;
    pendingEntryPayment = null; closeModal('modal-coin-confirm');
    if (!chargeEntryCoins(pend.type)) return;
    pend.onProceed();
}
function cancelEntryPayment() { pendingEntryPayment = null; closeModal('modal-coin-confirm'); }
function openTasksFromCoinConfirm() { cancelEntryPayment(); openDailyTasksModal(); }
function chargeEntryCoins(type) {
    if (!currentUser || !window.currentUserData) return true;
    const cost = COIN_ENTRY_COST[type] || 0; const have = getUserCoins();
    if (have < cost) { handleInsufficientCoins(cost, have); return false; }
    window.currentUserData.coins = have - cost; lastEntryCoinCost = cost;
    updateCoinDisplay(); persistCoins(); return true;
}

const DAILY_LOGIN_COINS = 100;
const DAILY_CLEAR_COIN_CAP = 100;
const DAILY_CHEST_COINS = 60;
const STREAK_MILESTONES = [
    { days: 3, coins: 150 }, { days: 7, coins: 300 }, { days: 14, coins: 500 }, { days: 30, coins: 1000 }
];
const DAILY_TASKS = [
    { id: 'runs',  field: 'runs',         icon: 'fa-flag-checkered', color: 'var(--duo-blue)',   title: '勤練習：完成 2 次關卡', hint: '不論幾顆星，完成就算！', target: 2,   reward: 30, kind: 'count' },
    { id: 'focus', field: 'focusSeconds', icon: 'fa-stopwatch',      color: 'var(--duo-purple)', title: '專注學習 10 分鐘',      hint: '認真作答才會計時喔',     target: 600, reward: 30, kind: 'minutes' },
    { id: 'star',  field: 'starRuns',     icon: 'fa-star',           color: 'var(--duo-gold)',   title: '小小成就：拿到 1 顆星以上', hint: '答題率超過 50% 就有星星', target: 1, reward: 30, kind: 'count' }
];
function getStreakMilestoneCoins(streak) {
    const m = STREAK_MILESTONES.find(x => x.days === streak);
    if (m) return m.coins;
    if (streak > 30 && streak % 30 === 0) return 1000;
    return 0;
}
function getNextStreakMilestone(streak) {
    const m = STREAK_MILESTONES.find(x => x.days > streak);
    if (m) return m;
    return { days: (Math.floor(streak / 30) + 1) * 30, coins: 1000 };
}
const DAILY_RESET_HOUR = 4;
function getDailyResetDateString() { return getLocalDateString(new Date(Date.now() - DAILY_RESET_HOUR * 60 * 60 * 1000)); }
function getDailyTasksState() {
    const ud = window.currentUserData; if (!ud) return null;
    const today = getDailyResetDateString();
    if (!ud.dailyTasks || ud.dailyTasks.date !== today) {
        ud.dailyTasks = { date: today, loginClaimed: false, clearCoins: 0, runs: 0, focusSeconds: 0, starRuns: 0, claimed: { runs: false, focus: false, star: false, chest: false } };
    }
    if (!ud.dailyTasks.claimed) ud.dailyTasks.claimed = { runs: false, focus: false, star: false, chest: false };
    return ud.dailyTasks;
}
function isDailyTaskDone(st, t) { return (Number(st[t.field]) || 0) >= t.target; }
async function persistDailyTasks() {
    if (!currentUser || !window.currentUserData || !window.currentUserData.dailyTasks) return;
    try { await db.collection('users').doc(currentUser.uid).set({ dailyTasks: window.currentUserData.dailyTasks }, { merge: true }); }
    catch (e) { console.error("更新每日任務失敗:", e); }
}
function updateDailyTaskBadge() {
    const dot = byId('daily-task-dot'); if (!dot) return;
    let show = false; const st = getDailyTasksState();
    if (st) {
        show = DAILY_TASKS.some(t => isDailyTaskDone(st, t) && !st.claimed[t.id]) ||
               (DAILY_TASKS.every(t => isDailyTaskDone(st, t)) && !st.claimed.chest);
    }
    setDisplay(dot, show ? 'block' : 'none');
}
function notifyDailyTaskDone(t) { showCoinToast(`✅ 每日任務完成：${t.title}！回地圖點 🎁 領獎勵`); }
function recordDailyProgressAfterRun(stars) {
    const st = getDailyTasksState(); if (!st) return;
    const before = DAILY_TASKS.map(t => isDailyTaskDone(st, t));
    st.runs += 1; if (stars >= 1) st.starRuns += 1;
    DAILY_TASKS.forEach((t, i) => { if (!before[i] && isDailyTaskDone(st, t)) notifyDailyTaskDone(t); });
    updateDailyTaskBadge(); persistDailyTasks();
}
function addDailyFocusProgress(sec) {
    const st = getDailyTasksState(); if (!st) return;
    const t = DAILY_TASKS.find(x => x.id === 'focus');
    const wasDone = isDailyTaskDone(st, t); st.focusSeconds += sec;
    if (!wasDone && isDailyTaskDone(st, t)) notifyDailyTaskDone(t);
    updateDailyTaskBadge();
}
async function claimDailyLoginBonus() {
    if (!currentUser || !window.currentUserData) return;
    const loginModal = byId('login-modal');
    if (loginModal && loginModal.classList.contains('show')) { setTimeout(() => claimDailyLoginBonus(), 1200); return; }
    if (!beginExclusiveSettlement('daily-login', getDailyResetDateString())) return;
    const st = getDailyTasksState(); if (st.loginClaimed) { updateDailyTaskBadge(); return; }
    st.loginClaimed = true; await addCoins(DAILY_LOGIN_COINS); await persistDailyTasks();
    const streak = Number(window.currentUserData.streakDays) || 0; const next = getNextStreakMilestone(streak);
    byId('lbl-daily-login-coins').innerText = `+${DAILY_LOGIN_COINS} 金幣`;
    byId('lbl-daily-login-streak').innerText = `連續學習 ${streak} 天｜再學 ${Math.max(1, next.days - streak)} 天，額外獎勵 +${next.coins} 金幣`;
    openModal('modal-daily-login'); updateDailyTaskBadge();
}
async function claimDailyTask(id) {
    const st = getDailyTasksState(); if (!st || st.claimed[id]) return;
    let reward = 0;
    if (id === 'chest') { if (!DAILY_TASKS.every(t => isDailyTaskDone(st, t))) return; reward = DAILY_CHEST_COINS; }
    else { const t = DAILY_TASKS.find(x => x.id === id); if (!t || !isDailyTaskDone(st, t)) return; reward = t.reward; }
    if (!beginExclusiveSettlement('daily-task', `${st.date}:${id}`)) return;
    if (st.claimed[id]) return;
    st.claimed[id] = true; await addCoins(reward); await persistDailyTasks();
    showCoinToast(`🎉 領取成功 +${reward} 金幣`); renderDailyTasksModal(); updateDailyTaskBadge();
}
function renderDailyTasksModal() {
    const st = getDailyTasksState(); const list = byId('daily-task-list'); const footer = byId('daily-task-footer');
    if (!st || !list) return;
    const signature = JSON.stringify([st.date, st.runs, st.focusSeconds, st.starRuns, st.clearCoins, st.claimed, window.currentUserData.streakDays || 0]);
    if (__dailyTasksRenderSignature === signature && list.childElementCount > 0) return;
    __dailyTasksRenderSignature = signature;
    const rowHtml = (icon, color, title, hint, pct, progressLabel, done, claimed, claimId, reward) => {
        let right;
        if (claimed) right = `<span style="color:#16a34a; font-weight:900; font-size:0.85rem; white-space:nowrap;">✔ 已領取</span>`;
        else if (done) right = `<button class="btn-3d btn-3d-primary" onclick="claimDailyTask('${claimId}')" style="padding:8px 12px; font-size:0.85rem; white-space:nowrap;">領取 +${reward}</button>`;
        else right = `<span style="color:var(--duo-gold); font-weight:900; font-size:0.85rem; white-space:nowrap;"><i class="fa-solid fa-circle-dollar-to-slot"></i> +${reward}</span>`;
        return `<div style="display:flex; align-items:center; gap:10px; padding:12px; border:2px solid ${done ? '#bbf7d0' : '#e2e8f0'}; background:${done ? '#f0fdf4' : '#fff'}; border-radius:14px; text-align:left;">
            <div style="width:38px; height:38px; border-radius:50%; background:#f1f5f9; display:flex; align-items:center; justify-content:center; flex-shrink:0;"><i class="fa-solid ${icon}" style="color:${color};"></i></div>
            <div style="flex:1; min-width:0;">
                <div style="font-weight:900; color:#1e293b; font-size:0.95rem;">${title}</div>
                <div style="font-size:0.75rem; color:#94a3b8; font-weight:700; margin-bottom:5px;">${hint}</div>
                <div style="height:8px; background:#e2e8f0; border-radius:99px; overflow:hidden;"><div style="width:${pct}%; height:100%; background:var(--duo-green);"></div></div>
                <div style="font-size:0.72rem; color:#64748b; font-weight:800; margin-top:3px;">${progressLabel}</div>
            </div>${right}</div>`;
    };
    let html = '';
    DAILY_TASKS.forEach(t => {
        const cur = Number(st[t.field]) || 0; const done = cur >= t.target;
        const pct = Math.min(100, Math.round(cur / t.target * 100));
        const label = (t.kind === 'minutes') ? `${Math.min(Math.floor(cur / 60), t.target / 60)} / ${t.target / 60} 分鐘` : `${Math.min(cur, t.target)} / ${t.target}`;
        html += rowHtml(t.icon, t.color, t.title, t.hint, pct, label, done, !!st.claimed[t.id], t.id, t.reward);
    });
    const doneCount = DAILY_TASKS.filter(t => isDailyTaskDone(st, t)).length;
    html += rowHtml('fa-gift', 'var(--duo-green)', '🎁 每日寶箱', '完成以上全部任務就能開啟', Math.round(doneCount / DAILY_TASKS.length * 100), `${doneCount} / ${DAILY_TASKS.length} 個任務`, doneCount === DAILY_TASKS.length, !!st.claimed.chest, 'chest', DAILY_CHEST_COINS);
    list.innerHTML = html;
    const streak = Number(window.currentUserData.streakDays) || 0; const next = getNextStreakMilestone(streak);
    footer.innerHTML = `<div><i class="fa-solid fa-circle-dollar-to-slot" style="color:var(--duo-gold);"></i> 今日過關金幣：${Math.min(st.clearCoins, DAILY_CLEAR_COIN_CAP)} / ${DAILY_CLEAR_COIN_CAP}（明天重新計算）</div>` +
        `<div><i class="fa-solid fa-fire" style="color:var(--duo-red);"></i> 連續學習 ${streak} 天，第 ${next.days} 天可得 +${next.coins} 金幣</div>`;
}
function openDailyTasksModal() { if (!window.currentUserData) return; renderDailyTasksModal(); openModal('modal-daily-tasks'); }
function handleInsufficientCoins(cost, have) {
    if (confirm(`金幣不足！進入此模式需要 ${cost} 枚金幣，你目前有 ${have} 枚。\n\n💡 賺金幣小撇步：\n・完成「每日任務」領金幣\n・完成「關卡任務」（語法測驗全對）\n・明天登入再領每日獎勵\n\n要現在查看每日任務嗎？`)) openDailyTasksModal();
}
async function addXP(amount) {
    if (!currentUser || !window.currentUserData) return;
    window.currentUserData.xp = (window.currentUserData.xp || 0) + amount;
    renderUserInfo();
    try {
        await db.collection('users').doc(currentUser.uid).set({
            xp: firebase.firestore.FieldValue.increment(amount),
            dailyPracticeXpDate: window.currentUserData.dailyPracticeXpDate || '',
            dailyPracticeXpUsed: window.currentUserData.dailyPracticeXpUsed || 0
        }, { merge: true });
    } catch (e) { console.error("更新 XP 失敗:", e); }
}
