/*
 * ladder.js — 單關三階學習模式（延遲載入）
 * 已依定案更新（2026-12-21）：
 * 1. 標準路線先熱身第 1 階字卡，關卡只考第 2 階；第 1 階不在關卡內作答。
 * 2. 雙軌分流：練習模式（標準路線，可看答案、無淘汰）與挑戰模式（直接挑戰，只考第 3 階、每題一次、答錯不再出現）。
 * 3. 停用舊版 +150/+100/+30/+50/-50 雜項 XP，統一交由結算公式計算。
 * 4. 雙佇列排程：正常出題期冷卻倒數歸零優先插入；收尾期主佇列空時無視間隔依序彈出直到清空。
 * 5. 星星判定只看首次答對數（firstPassMid、firstPassHigh），採 Math.round 四捨五入。
 */

var LADDER_ENABLED = !/[?&]ladder=0(&|$)/.test(location.search);
var LADDER_MODES = ['shadow', 'word_shadow', 'word_choice', 'blocks'];
const LADDER_HINT_POINTS = 3;          // 每次挑戰的提示點
const LADDER_ADVANCE_GAP = 3;          // 答對升階／排入後續佇列間隔
const LADDER_RETRY_GAP = 2;            // 答錯或提示後最短冷卻間隔
const LADDER_RETRY_GAP_MAX = 4;        // 標準路線錯題重出冷卻上限
const LADDER_MAX_RETRY = 2;
const LADDER_SCORED_TIERS = 1;         // 標準路線只考第 2 階
const LADDER_DIRECT_SCORED_TIERS = 1;  // 直接挑戰只考第 3 階
const LADDER_RETRY_ROOM_PER_CORE = 1;  // 標準路線每題最多再重出 1 次（共 2 次作答）
const LADDER_STANDARD_QUESTION_CAP = 15; // 舊的標準路線單場上限；現改依題型上限，此常數保留不刪
const LADDER_STANDARD_QUESTION_CAP_BY_MODE = {
    word_shadow: 12,   // 單字跟讀
    word_choice: 14,   // 單字選擇
    shadow: 12,        // 句子跟讀
    blocks: 14,        // 字塊重組
    sentence_chat: 10  // 對話挑戰
};
const LADDER_STANDARD_QUESTION_CAP_FALLBACK = 12; // 未知題型
const LADDER_DIRECT_QUESTION_CAP_BY_MODE = {
    word_shadow: 8,    // 單字跟讀
    word_choice: 10,   // 單字選擇
    shadow: 8,         // 句子跟讀
    blocks: 10,        // 字塊重組
    sentence_chat: 6   // 對話挑戰
};
const LADDER_DIRECT_QUESTION_CAP_FALLBACK = 8; // 未知題型
const LADDER_MAX_PRESENT_FACTOR = 4;   // 呈現次數上限安全閥 = 題數 × 4
const LADDER_PASS_RATIO = 0.6;
const LADDER_STAR3_MAX_HINTS = 0;
const LADDER_WARMUP_ENABLED = true;
const LADDER_REVIEW_MAX = 3;
const LADDER_FLUENCY = { wordSec: 6, sentBase: 4, sentPerChar: 0.5, sentMin: 6, sentMax: 25 };
const LADDER_STAGE_TYPE = { 1: 'practice', 2: 'entry', 3: 'timed' };
const LADDER_SUPPORT = {
    shadow:      { 1: { audio: 'free', peek: 'free', auto: false }, 2: { audio: 'paid', peek: 'paid', auto: false }, 3: { audio: 'free', peek: 'off', auto: true  } },
    word_shadow: { 1: { audio: 'free', peek: 'free', auto: false }, 2: { audio: 'paid', peek: 'off',  auto: false }, 3: { audio: 'free', peek: 'off', auto: false } },
    word_choice: { 1: { audio: 'free', peek: 'off',  auto: false }, 2: { audio: 'free', peek: 'off',  auto: true  }, 3: { audio: 'free', peek: 'off', auto: true  } },
    blocks:      { 1: { audio: 'free', peek: 'free', auto: true  }, 2: { audio: 'free', peek: 'paid', auto: true  }, 3: { audio: 'free', peek: 'off', auto: true  } }
};
const LADDER_TIMER_KEY = { shadow: 'shadow', word_shadow: 'word-shadow', word_choice: 'word-choice', blocks: 'blocks' };
const LADDER_PROGRESS_ID = { shadow: 'lbl-shadow-progress', word_shadow: 'lbl-word-shadow-progress', word_choice: 'lbl-word-choice-progress', blocks: 'lbl-blocks-progress' };
const LADDER_PAGE_ID = { shadow: 'step-quiz-shadow', word_shadow: 'step-quiz-word-shadow', word_choice: 'step-quiz-word-choice', blocks: 'step-quiz-blocks' };
const LADDER_TITLE_ID = { shadow: 'lbl-shadow-mode-title', word_shadow: 'lbl-word-shadow-title', word_choice: 'lbl-word-choice-title', blocks: 'lbl-blocks-mode-title' };
const LADDER_TITLE_NAME = { shadow: '句子跟讀', word_shadow: '單字跟讀', word_choice: '單字選擇', blocks: '字塊重組' };

let ladderPendingEntry = null;
let ladderFluencyTimer = null;
let ladderListRows = [];
let ladderCards = { list: [], i: 0, mode: 'warmup', onDone: null };

function ladderEsc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function ladderResetSession() {
    ladderStopFluency(true);
    Object.keys(ladderSession).forEach(k => delete ladderSession[k]);
    Object.assign(ladderSession, {
        active: false, route: 'standard', mode: '', lesson: '', lessonKey: '', kind: 'S',
        items: [], mainQueue: [], cooldownQueue: [], reviewQueue: [], reviewCooldownQueue: [],
        totalItems: 0, presented: 0, gradedPresented: 0, coreGradedPresented: 0, reviewGradedPresented: 0,
        lastKey: '', current: null, phase: 'idle', reviewWarmupDone: false, finishing: false, runId: '',
        hintPoints: LADDER_HINT_POINTS, hintsUsedTotal: 0,
        // 新公式計數器（第 1 階不記任何 XP）
        firstPassMid: 0, firstPassHigh: 0, retryPassMid: 0,
        practiceFirstMid: 0, practiceFirstHigh: 0, practiceRetryOrHint: 0,
        totalWrongCount: 0,
        bossItems: [], bossIndex: 0, bossCorrect: 0, bossFluent: 0,
        fluentXp: 0, sessionXp: 0, xpPenalty: 0, firstMasteredCount: 0, combo: 0, bestCombo: 0, result: null
    });
}
ladderResetSession();

/* ---------- 題目識別碼 ---------- */
function ladderKindPrefix(mode) { return mode === 'shadow' ? 'S' : (mode === 'blocks' ? 'B' : 'W'); }
function ladderLessonKey(lesson, mode, unitId) {
    return `${currentConfig.category}_${currentConfig.level}_${unitId || currentConfig.unit_id}_${lesson}_${mode}`;
}
function ladderRawId(r) {
    if (r && !Array.isArray(r) && r.id !== undefined && r.id !== null && String(r.id).trim() !== '') return String(r.id).trim();
    const v = getItemField(r, 'id');
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
    const text = String(getItemField(r, 'text') || (r && !Array.isArray(r) ? (r.fulltext || '') : '')).trim();
    if (!text) return '';
    return ['auto', getItemField(r, 'level'), getItemField(r, 'unit_id'), getItemField(r, 'lesson'), text].join('_');
}
function ladderRawRows(mode, lesson, unitId) {
    const dataset = (mode === 'shadow') ? 'shadow' : (mode === 'blocks') ? 'blocks' : 'word';
    return getIndexedItems(dataset, currentConfig.level, unitId || currentConfig.unit_id, lesson);
}
function ladderCoreItems() { return (ladderSession.items || []).filter(i => !i.isReview); }
function ladderReviewItems() { return (ladderSession.items || []).filter(i => i.isReview); }
function ladderWasWrongBefore(st) {
    return ladderLastPlayWrong(st, false);
}
function ladderWasFailedBefore(st) {
    return ladderLastPlayWrong(st, true);
}
function ladderLastPlayWrong(st, failedOnly) {
    if (!st) return false;
    if (st.lastWrong === 1 || st.lastWrong === true) return true;
    if (st.lastWrong === 0 || st.lastWrong === false) return false;
    // 舊存檔沒有 lastWrong：已熟練的題不再當錯題；未熟練且累計答錯／提示過的題先視為上次未過。
    if (st.ok) return false;
    if (failedOnly) return (Number(st.w) || 0) > 0;
    return (Number(st.w) || 0) > 0 || (Number(st.h) || 0) > 0;
}
function ladderOrderWrongFirst(items) {
    const wrong = [];
    const rest = [];
    (items || []).forEach(it => {
        if (it && !it.isReview && ladderWasWrongBefore(it.prev)) wrong.push(it);
        else rest.push(it);
    });
    return wrong.concat(rest);
}
function ladderDrawOffsetKey(route) {
    const uid = (typeof currentUser !== 'undefined' && currentUser && currentUser.uid) ? currentUser.uid : 'x';
    const base = `ladder_draw_offset_${uid}_${ladderSession.lessonKey || ''}`;
    if (!route || route === 'standard') return base;
    return `${base}_${route}`;
}
function ladderReadDrawOffset(span, route) {
    if (!span) return 0;
    try {
        const raw = Number(localStorage.getItem(ladderDrawOffsetKey(route)) || 0);
        if (!Number.isFinite(raw) || raw < 0) return 0;
        return Math.floor(raw) % span;
    } catch (e) {
        return 0;
    }
}
function ladderWriteDrawOffset(next, route) {
    try { localStorage.setItem(ladderDrawOffsetKey(route), String(next)); } catch (e) {}
}
function ladderRotateTier(list, need, route, tier) {
    if (!list.length || need <= 0) return [];
    const offset = ladderReadDrawOffset(list.length, `${route}_${tier}`);
    const picked = [];
    for (let i = 0; i < need && i < list.length; i++) picked.push(list[(offset + i) % list.length]);
    ladderWriteDrawOffset((offset + picked.length) % list.length, `${route}_${tier}`);
    return picked;
}
function ladderDrawCappedRunItems(orderedCore, cap, wasWrong, route) {
    const list = orderedCore || [];
    if (list.length <= cap) return list.slice();
    const wrong = list.filter(it => wasWrong(it.prev));
    const neverAsked = list.filter(it => !wasWrong(it.prev) && !it.prev);
    const asked = list.filter(it => !wasWrong(it.prev) && it.prev);
    const picked = [];
    const take = (tierList, tier) => {
        const room = cap - picked.length;
        if (room <= 0) return;
        picked.push(...ladderRotateTier(tierList, room, route, tier));
    };
    // 錯題超過上限時，仍留名額給從未出過的題，避免重玩永遠抽不到新題。
    if (wrong.length >= cap && neverAsked.length) {
        picked.push(...ladderRotateTier(wrong, cap - 1, route, 'wrong'));
        picked.push(...ladderRotateTier(neverAsked, 1, route, 'new'));
        return picked;
    }
    take(wrong, 'wrong');
    take(neverAsked, 'new');
    take(asked, 'seen');
    return picked;
}
function ladderStandardUniqueDrawCap(mode) {
    return Math.max(1, ladderStandardQuestionCap(mode) - 1);
}
function ladderDrawStandardRunItems(orderedCore, mode) {
    const list = orderedCore || [];
    const uniqueCap = ladderStandardUniqueDrawCap(mode);
    if (list.length <= uniqueCap) return list.slice();
    return ladderDrawCappedRunItems(list, uniqueCap, ladderWasWrongBefore, 'standard');
}
function ladderDrawDirectRunItems(orderedCore, mode) {
    return ladderDrawCappedRunItems(orderedCore, ladderDirectQuestionCap(mode), ladderWasFailedBefore, 'direct');
}
function ladderDirectQuestionCap(mode) {
    const key = mode || (typeof ladderSession !== 'undefined' && ladderSession.mode) || '';
    const cap = LADDER_DIRECT_QUESTION_CAP_BY_MODE[key];
    return (typeof cap === 'number') ? cap : LADDER_DIRECT_QUESTION_CAP_FALLBACK;
}
function ladderStandardQuestionCap(mode) {
    const key = mode || (typeof ladderSession !== 'undefined' && ladderSession.mode) || '';
    const cap = LADDER_STANDARD_QUESTION_CAP_BY_MODE[key];
    return (typeof cap === 'number') ? cap : LADDER_STANDARD_QUESTION_CAP_FALLBACK;
}
function ladderCoreGradedCap(coreCount, route, mode) {
    const n = Math.max(0, Number(coreCount) || 0);
    const activeRoute = route || (typeof ladderSession !== 'undefined' && ladderSession.route) || 'standard';
    if (activeRoute === 'direct') return Math.min(n, ladderDirectQuestionCap(mode)) * LADDER_DIRECT_SCORED_TIERS;
    const room = n * LADDER_SCORED_TIERS + n * LADDER_RETRY_ROOM_PER_CORE;
    return Math.min(ladderStandardQuestionCap(mode), room);
}
function ladderRetryCooldown() {
    return LADDER_RETRY_GAP + Math.floor(Math.random() * (LADDER_RETRY_GAP_MAX - LADDER_RETRY_GAP + 1));
}
function ladderStartingLevel(st, route, mode) {
    // 直接挑戰每場固定第 3 階，忽略舊的 lv／ok；熟練狀態只留給複習挑題。
    if (route === 'direct') return 3;
    // 標準路線關卡只考第 2 階；第 1 階改在進關前熱身字卡。
    return 2;
}
function ladderFilterOpenItems(queue) {
    return (queue || []).filter(i => !i.mastered && !i.review);
}
function ladderPickFromQueues(mainName, coolName) {
    const S = ladderSession;
    S[coolName] = ladderFilterOpenItems(S[coolName]);
    S[mainName] = ladderFilterOpenItems(S[mainName]);
    const readyIdx = S[coolName].findIndex(i => i.cooldown <= 0);
    if (readyIdx !== -1) return S[coolName].splice(readyIdx, 1)[0];
    if (S[mainName].length > 0) {
        let pickIdx = 0;
        if (S[mainName][0].key === S.lastKey && S[mainName].length > 1) pickIdx = 1;
        return S[mainName].splice(pickIdx, 1)[0];
    }
    if (S[coolName].length > 0) return S[coolName].shift();
    return null;
}
function ladderCorePhaseOpen() {
    const S = ladderSession;
    if ((S.coreGradedPresented || 0) >= ladderCoreGradedCap(S.totalItems)) return false;
    return ladderFilterOpenItems(S.mainQueue).length + ladderFilterOpenItems(S.cooldownQueue).length > 0;
}

function ladderReviewRef(mode, i, idx) {
    if (mode === 'shadow') {
        let trans = '';
        if (Array.isArray(i)) {
            const langMap = { 'zh': 5, 'en': 6, 'ja': 7 };
            trans = i[langMap[currentConfig.lang] || 5] || '';
        } else {
            trans = (currentConfig.lang === 'en') ? (i.en || i.zh_tw || '') :
                    (currentConfig.lang === 'ja') ? (i.ja || i.kr || i.zh_tw || '') : (i.zh_tw || i.zh || '');
        }
        return { id: getItemField(i, 'id') || idx + 1, text: Array.isArray(i) ? i[4] : (i.text || ''),
            zh_tw: Array.isArray(i) ? i[5] : (i.zh_tw || i.zh || ''), translation: trans,
            audioUrl: Array.isArray(i) ? i[8] : (i.audiourl || i.audio_url || ''), hint: Array.isArray(i) ? i[9] : (i.hint || '') };
    }
    if (mode === 'blocks') {
        let trans = '';
        if (Array.isArray(i)) {
            const bLangMap = { 'zh': 6, 'en': 7, 'ja': 8 };
            trans = i[bLangMap[currentConfig.lang] || 6] || '';
        } else {
            trans = (currentConfig.lang === 'en') ? (i.en || i.zh_tw || '') :
                    (currentConfig.lang === 'ja') ? (i.ja || i.kr || i.zh_tw || '') : (i.zh_tw || i.zh || '');
        }
        const optRaw = Array.isArray(i) ? i[5] : (i.optionsjson || i.options || '');
        const opts = typeof optRaw === 'string' ? optRaw.split(',').map(s => s.trim()).filter(Boolean) : (Array.isArray(optRaw) ? optRaw : []);
        return { id: getItemField(i, 'id') || idx + 1, fullText: Array.isArray(i) ? i[4] : (i.fulltext || i.text || ''),
            voice: Array.isArray(i) ? (i[10] || '') : (i.voice || ''), options: shuffleArray(opts), translation: trans,
            audioUrl: Array.isArray(i) ? i[9] : (i.audiourl || i.audio_url || '') };
    }
    return i;
}

function ladderKeysValid(mode, lesson) {
    const rows = ladderRawRows(mode, lesson);
    if (!rows.length) return false;
    const seen = new Set();
    for (const r of rows) {
        const id = ladderRawId(r);
        if (!id || seen.has(id)) {
            console.warn(`LADDER: ID 缺失或重複，這一關改用原本模式 (${mode}/${lesson})`);
            return false;
        }
        seen.add(id);
    }
    return true;
}
function ladderCanHandle(mode, lesson) {
    return LADDER_ENABLED && LADDER_MODES.includes(mode) && !!currentUser && !!window.currentUserData && ladderKeysValid(mode, lesson);
}

/* ---------- 學生狀態存取 ---------- */
function ladderStateDocRef(lessonKey) {
    return db.collection('users').doc(currentUser.uid).collection('qstate').doc(String(lessonKey).replace(/\//g, '_'));
}
function ladderPendingKey(lessonKey) { return `ladder_pending_${currentUser ? currentUser.uid : 'x'}_${lessonKey}`; }

async function ladderLoadState(lessonKey) {
    let items = {};
    try {
        const snap = await Promise.race([
            ladderStateDocRef(lessonKey).get(),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))
        ]);
        if (snap && snap.exists) items = (snap.data() || {}).items || {};
    } catch (e) { console.warn('LADDER: 讀取題目狀態失敗，改用空白狀態', e); }
    try {
        const raw = localStorage.getItem(ladderPendingKey(lessonKey));
        if (raw) {
            const pend = JSON.parse(raw);
            Object.keys(pend).forEach(k => { if (!items[k] || (pend[k].t || 0) > (items[k].t || 0)) items[k] = pend[k]; });
        }
    } catch (e) {}
    return items;
}

function ladderBuildStateMap(items, total) {
    const write = {};
    const sum = { m: 0, n: total, c1: 0, c2: 0, c3: 0 };
    (items || []).forEach(it => {
        let st = null;
        if (it.touched) {
            st = {
                lv: Math.max(1, Math.min(3, it.lv)), ok: it.mastered ? 1 : 0,
                w: ((it.prev && it.prev.w) || 0) + it.wrong, h: ((it.prev && it.prev.h) || 0) + it.hints, xp: (it.xpAwarded || (it.prev && it.prev.xp)) ? 1 : 0, t: Date.now(),
                lastWrong: (it.lastWrong === 0 || it.lastWrong === 1) ? it.lastWrong : ((it.prev && (it.prev.lastWrong === 0 || it.prev.lastWrong === 1)) ? it.prev.lastWrong : 0)
            };
            write[it.stateKey || it.key] = st;
        } else if (it.prev) { st = it.prev; }
        if (!st) return;
        if (st.ok) sum.m++; else if (st.lv >= 3) sum.c3++; else if (st.lv === 2) sum.c2++; else sum.c1++;
    });
    return { write, summary: sum };
}

async function ladderSaveState() {
    const S = ladderSession;
    if (!currentUser || !S.lessonKey) return;
    const uid = currentUser.uid;
    window.currentUserData.lessonSummary = window.currentUserData.lessonSummary || {};
    const saveCore = (S.coreBank && S.coreBank.length) ? S.coreBank : ladderCoreItems();
    const groups = [{ lessonKey: S.lessonKey, items: saveCore, total: S.bankTotal || S.totalItems, isCurrent: true }];
    const reviewGroups = {};
    ladderReviewItems().forEach(it => {
        if (!reviewGroups[it.originLessonKey]) {
            reviewGroups[it.originLessonKey] = { lessonKey: it.originLessonKey, items: [], total: it.originTotal || 0, stored: it.originStored || {}, isCurrent: false };
        }
        reviewGroups[it.originLessonKey].items.push(it);
    });
    Object.values(reviewGroups).forEach(g => {
        const touchedKeys = new Set(g.items.map(i => i.stateKey));
        Object.keys(g.stored).forEach(k => {
            if (!touchedKeys.has(k)) g.items.push({ key: k, stateKey: k, prev: g.stored[k], touched: false });
        });
        groups.push(g);
    });

    const summaryWrites = {};
    const writes = groups.map(g => {
        const { write, summary } = ladderBuildStateMap(g.items, g.total);
        const prevSum = window.currentUserData.lessonSummary[g.lessonKey] || {};
        summary.stars = Math.max(prevSum.stars || 0, g.isCurrent && S.result ? S.result.stars : 0);
        summary.route = g.isCurrent ? S.route : (prevSum.route || S.route);
        summary.t = Date.now();
        window.currentUserData.lessonSummary[g.lessonKey] = summary;
        summaryWrites[g.lessonKey] = summary;
        const pKey = ladderPendingKey(g.lessonKey);
        try {
            if (Object.keys(write).length) {
                const old = JSON.parse(localStorage.getItem(pKey) || '{}');
                localStorage.setItem(pKey, JSON.stringify(Object.assign(old, write)));
            }
        } catch (e) {}
        return { lessonKey: g.lessonKey, write, pKey };
    });
    bumpRoadmapVersion();
    try {
        await Promise.all(writes.filter(w => Object.keys(w.write).length).map(w =>
            ladderStateDocRef(w.lessonKey).set({ items: w.write, updatedAt: Date.now() }, { merge: true })));
        await db.collection('users').doc(uid).set({ lessonSummary: summaryWrites }, { merge: true });
        writes.forEach(w => { try { localStorage.removeItem(w.pKey); } catch (e) {} });
    } catch (e) {
        console.error('LADDER: 儲存題目狀態失敗（已存在本機，下次進入會補寫）', e);
    }
}

async function ladderLoadReviewItems(coreCount, coreIds) {
    const S = ladderSession;
    const cap = coreCount < 10 ? (10 - coreCount) : Math.min(LADDER_REVIEW_MAX, Math.max(1, Math.ceil(coreCount * 0.2)));
    const summaries = (window.currentUserData && window.currentUserData.lessonSummary) || {};
    const prefix = `${currentConfig.category}_${currentConfig.level}_`;
    const suffix = `_${S.mode}`;
    const lessons = Object.keys(summaries).filter(k => {
        if (k === S.lessonKey || !k.startsWith(prefix) || !k.endsWith(suffix)) return false;
        const sm = summaries[k] || {};
        return sm.n && (sm.m || 0) < sm.n;
    }).sort((a, b) => ((summaries[b].t || 0) - (summaries[a].t || 0))).slice(0, 6);
    const candidates = [];
    for (const lessonKey of lessons) {
        const middle = lessonKey.slice(prefix.length, -suffix.length);
        const parts = middle.split('_');
        if (parts.length < 2) continue;
        const unitId = parts[0], lesson = parts.slice(1).join('_');
        const rows = ladderRawRows(S.mode, lesson, unitId);
        if (!rows.length) continue;
        const stored = await ladderLoadState(lessonKey);
        if (!S.active) return [];
        rows.forEach((row, idx) => {
            const rawId = ladderRawId(row);
            if (!rawId || coreIds.has(rawId)) return;
            const stateKey = `${S.kind}:${rawId}`;
            const st = stored[stateKey];
            if (!st || st.ok) return;
            candidates.push({ row, idx, rawId, stateKey, st, lessonKey, unitId, lesson, total: rows.length, stored });
        });
    }
    candidates.sort((a, b) => ((a.st.lv || 1) - (b.st.lv || 1)) || ((b.st.w || 0) - (a.st.w || 0)) || ((b.st.t || 0) - (a.st.t || 0)));
    const seen = new Set();
    const picked = [];
    for (const c of candidates) {
        if (seen.has(c.rawId)) continue;
        seen.add(c.rawId);
        let lv = Math.max(1, Math.min(3, c.st.lv || 1));
        if (S.route === 'direct') lv = 3;
        else lv = 2;
        picked.push({
            key: `R:${c.lessonKey}:${c.stateKey}`, stateKey: c.stateKey, ref: ladderReviewRef(S.mode, c.row, c.idx),
            idx: coreCount + picked.length, prev: c.st, lv, mastered: false, review: false,
            wrong: 0, hints: 0, retries: 0, cooldown: 0, midAttempted: false, highAttempted: false,
            midFirstPassed: false, highFirstPassed: false, needTeach: false, touched: false,
            isReview: true, originLessonKey: c.lessonKey, originUnitId: c.unitId, originLesson: c.lesson,
            originTotal: c.total, originStored: c.stored
        });
        if (picked.length >= cap) break;
    }
    return picked;
}

/* ---------- 進入關卡：單字列表 / 路線選擇 ---------- */
function ladderHandleEntry(unitId, lesson, mode, label) {
    const canLadder = ladderCanHandle(mode, lesson);
    if (!canLadder && mode !== 'word_shadow') return false;
    ladderResetSession();
    pendingLesson = lesson;
    pendingMode = mode;
    ladderPendingEntry = { unitId: unitId, lesson: lesson, mode: mode, label: label, canLadder: canLadder };
    if (mode === 'word_shadow') ladderOpenWordList();
    else ladderShowRouteModal();
    return true;
}

function ladderShowRouteModal() {
    const e = ladderPendingEntry;
    if (!e) return;
    byId('ld-route-title').innerText = String(e.label || '關卡挑戰').replace(/^\s*\d+\s*/, '');
    const sm = ((window.currentUserData && window.currentUserData.lessonSummary) || {})[ladderLessonKey(e.lesson, e.mode, e.unitId)];
    byId('ld-route-sub').innerText = (sm && sm.n) ? `目前熟練 ${sm.m || 0} / ${sm.n} 題` : '第一次挑戰這一關';
    const hearts = (typeof getHearts === 'function') ? getHearts() : 3;
    const directName = byId('ld-route-direct-name');
    if (directName) directName.innerText = hearts <= 0 ? '愛心不足，向朋友求助' : '直接挑戰';
    if (typeof ensureFeature === 'function') ensureFeature(featureForMode(e.mode)).catch(() => {});
    openModal('modal-select-route');
}

async function ladderChooseRoute(route) {
    if (typeof focusTypingInputFromStartGesture === 'function') focusTypingInputFromStartGesture();
    const e = ladderPendingEntry;
    if (!e) return;
    if (route === 'direct' && typeof getHearts === 'function' && getHearts() <= 0) {
        closeModal('modal-select-route');
        openHeartHelpModal('ask');
        return;
    }
    try {
        await ensureFeature(featureForMode(e.mode));
    } catch (error) {
        console.error(error);
        alert('關卡載入失敗，請確認網路後再試一次。');
        return;
    }
    requestEntryPayment('ladder', () => ladderLaunch(route));
}

function ladderLaunch(route) {
    const e = ladderPendingEntry;
    if (!e) return;
    closeModal('modal-select-route');
    ladderResetSession();
    ladderSession.active = true;
    ladderSession.route = route;
    ladderSession.mode = e.mode;
    ladderSession.lesson = e.lesson;
    ladderSession.lessonKey = ladderLessonKey(e.lesson, e.mode, e.unitId);
    ladderSession.kind = ladderKindPrefix(e.mode);
    activeChallengeType = 'practice';
    selectLessonAndMode(e.lesson, e.mode);
}

/* ---------- 單字列表頁 ---------- */
function ladderOpenWordList() {
    const e = ladderPendingEntry;
    ladderListRows = ladderRawRows('word_shadow', e.lesson);
    byId('ld-list-title').innerText = String(e.label || '單字列表').replace(/^\s*\d+\s*/, '');
    const sm = ((window.currentUserData && window.currentUserData.lessonSummary) || {})[ladderLessonKey(e.lesson, 'word_shadow', e.unitId)];
    byId('ld-list-sub').innerText = `共 ${ladderListRows.length} 個單字` + ((sm && sm.n) ? `｜已熟練 ${sm.m || 0}/${sm.n}` : '');
    byId('ld-word-list').innerHTML = ladderListRows.map((r, i) => {
        const pos = getItemField(r, 'pos');
        return `<div class="ld-word-row">
            <div class="ld-w-main">
                <div class="ld-w-text">${ladderEsc(r.text)}</div>
                ${pos ? `<div class="ld-w-pos">${ladderEsc(pos)}</div>` : ''}
            </div>
            <div class="ld-w-side">
                <div class="ld-w-actions">
                    <button class="ld-icon-btn ld-play-btn" onclick="ladderPlayListWord(${i})" title="播放發音"><i class="fa-solid fa-volume-high"></i></button>
                </div>
                <div class="ld-w-mean">${ladderEsc(getWordTranslation(r))}</div>
            </div>
        </div>`;
    }).join('');
    goToStep('step-word-list');
    const view = byId('learning-content-view');
    if (view) view.scrollTop = 0;
}

async function ladderPlayListWord(i) {
    const r = ladderListRows[i];
    if (!r) return;
    try {
        await ensureFeature('shared');
        playAudioOrTTS(r.audio_url, r.text, 0.85);
    } catch (error) {
        console.error(error);
        showCoinToast('發音載入失敗，請確認網路後再試一次');
    }
}
async function ladderOpenFlashcards() {
    const e = ladderPendingEntry;
    if (!e) return;
    try {
        await ensureFeature('flashcard');
        launchFlashcardForStage(e.unitId, e.lesson);
    } catch (error) {
        console.error(error);
        alert('單字卡載入失敗，請確認網路後再試一次。');
    }
}
function ladderBackFromList() { goToStep('step-lesson'); }
function ladderStartFromList() {
    if (typeof focusTypingInputFromStartGesture === 'function') focusTypingInputFromStartGesture();
    const e = ladderPendingEntry;
    if (e && e.canLadder === false && typeof openOldModeTypeModal === 'function') openOldModeTypeModal(e.unitId, e.lesson, e.mode, e.label);
    else ladderShowRouteModal();
}

/* ---------- 通用資訊視窗 ---------- */
let ladderInfoCallback = null;
function ladderShowInfo(title, text, btnText, cb) {
    byId('ld-info-title').innerText = title;
    byId('ld-info-text').innerText = text;
    byId('ld-info-btn').innerText = btnText || '開始';
    ladderInfoCallback = cb || null;
    openModal('modal-ld-info');
}
function ladderInfoOk() {
    closeModal('modal-ld-info');
    const cb = ladderInfoCallback;
    ladderInfoCallback = null;
    if (cb) cb();
}

/* ---------- 階梯引擎：開始（雙佇列初始化）---------- */
async function ladderBegin() {
    const S = ladderSession;
    const isWord = (S.kind === 'W');
    const base = isWord ? wordQuestions.slice() : questions.slice();
    const keys = base.map(r => `${S.kind}:${ladderRawId(r)}`);
    const valid = base.length > 0 && keys.every(k => !k.endsWith(':')) && new Set(keys).size === keys.length;
    if (!valid) {
        console.warn('LADDER: 題目 ID 不完整，改用原本練習模式');
        S.active = false;
        activeChallengeType = 'practice';
        if (isWord) { wordQuestions = base; wordIndex = 0; if (base.length) displayWordQuestion(); }
        else { questions = base; currentIndex = 0; if (base.length) displayQuestion(); }
        return;
    }
    if (isWord) { wordQuestions = []; wordIndex = -1; } else { questions = []; currentIndex = -1; }
    totalChallengeQuestions = 999999;

    const coreIds = new Set(base.map(r => ladderRawId(r)));
    const [stored, reviewItems] = await Promise.all([
        ladderLoadState(S.lessonKey),
        ladderLoadReviewItems(base.length, coreIds)
    ]);
    if (!S.active) return;

    S.runId = S.runId || `ladder_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    S.items = base.map((ref, idx) => {
        const st = stored[keys[idx]] || null;
        const lv = ladderStartingLevel(st, S.route, S.mode);
        return {
            key: keys[idx], ref: ref, idx: idx, prev: st, lv: lv, mastered: false, review: false,
            wrong: 0, hints: 0, retries: 0, cooldown: 0,
            midAttempted: false, highAttempted: false, midFirstPassed: false, highFirstPassed: false,
            needTeach: false, touched: false
        };
    });
    S.totalItems = S.items.length;
    S.items = S.items.concat(reviewItems);
    const warmupCore = ladderCoreItems();
    S.coreBank = warmupCore.slice();
    S.bankTotal = warmupCore.length;
    // 第 2 次以後：先前答錯或用過提示的核心題先出，其餘維持原順序。第一次沒有舊紀錄，順序不變。
    const orderedCore = ladderOrderWrongFirst(warmupCore);
    // 標準路線題數超過題型上限時，本場只抽出上限題數；錯題優先，其餘用輪替補滿。
    const runCore = (S.route === 'standard')
        ? ladderDrawStandardRunItems(orderedCore, S.mode)
        : (S.route === 'direct' ? ladderDrawDirectRunItems(orderedCore, S.mode) : orderedCore);
    S.items = runCore.concat(ladderReviewItems());
    S.totalItems = runCore.length;
    S.mainQueue = runCore.slice();
    S.cooldownQueue = [];
    S.reviewQueue = ladderReviewItems();
    S.reviewCooldownQueue = [];
    S.reviewWarmupDone = false;
    S.phase = 'ladder';

    const warm = (S.route === 'standard' && LADDER_WARMUP_ENABLED)
        ? orderedCore
        : [];
    if (warm.length) ladderShowCardPage(warm, { mode: 'warmup', onDone: () => ladderPresentNext() });
    else ladderPresentNext();
}

/* ---------- 雙佇列排程（正常出題期 + 收尾期）---------- */
function ladderPickNext() {
    const S = ladderSession;
    if (S.presented >= S.items.length * LADDER_MAX_PRESENT_FACTOR) return null;

    // 核心題優先；複習題等核心題結束後再出，避免佔掉計分名額。
    if ((S.coreGradedPresented || 0) < ladderCoreGradedCap(S.totalItems)) {
        const corePick = ladderPickFromQueues('mainQueue', 'cooldownQueue');
        if (corePick) return corePick;
    } else {
        S.mainQueue = [];
        S.cooldownQueue = [];
    }

    return ladderPickFromQueues('reviewQueue', 'reviewCooldownQueue');
}

function ladderDropUnaskedForReaskRoom() {
    const S = ladderSession;
    if (!S.active || S.route !== 'standard') return;
    const pending = (S.cooldownQueue || []).filter(i => !i.mastered && !i.review);
    if (!pending.length) return;
    const cap = ladderCoreGradedCap(S.bankTotal || S.totalItems, 'standard', S.mode);
    const slots = cap - (S.coreGradedPresented || 0);
    const unasked = (S.mainQueue || []).filter(i => !i.touched && !i.mastered && !i.review);
    let roomForUnasked = Math.max(0, slots - pending.length);
    while (unasked.length > roomForUnasked) {
        const drop = unasked.pop();
        S.mainQueue = (S.mainQueue || []).filter(i => i !== drop);
        S.items = (S.items || []).filter(i => i !== drop);
    }
}
function ladderPresentNext() {
    const S = ladderSession;
    if (!S.active) return;
    ladderDropUnaskedForReaskRoom();
    if (S.phase === 'ladder') {
        if (!ladderCorePhaseOpen() && !S.reviewWarmupDone) {
            S.reviewWarmupDone = true;
            const warm = (S.route === 'standard' && LADDER_WARMUP_ENABLED)
                ? ladderReviewItems().filter(i => !i.mastered)
                : [];
            if (warm.length) {
                ladderShowCardPage(warm, { mode: 'warmup', onDone: () => ladderPresentNext() });
                return;
            }
        }
        const item = ladderPickNext();
        if (!item) { ladderEndLadderPhase(); return; }
        if (item.needTeach) {
            item.needTeach = false;
            ladderShowCardPage([item], { mode: 'teach', onDone: () => ladderPresentItem(item) });
            return;
        }
        ladderPresentItem(item);
    }
}

function ladderPresentItem(item) {
    const S = ladderSession;
    if (!S.active) return;
    S.current = { item: item, stage: item.lv, startTs: 0, displayTs: 0, answerStartTs: 0, answerMethod: '', deviceIssue: false,
                  passed: false, hintUsed: false, audioPaid: false, peekPaid: false, elapsedMs: null };
    ladderPresentCurrent();
}

function ladderApplyStageFlags(type) {
    activeChallengeType = type;
    const is0A = (normalizeLevelStr(currentConfig.level) === '0A');
    if (ladderSession.mode === 'shadow') {
        isSentenceKeywordMode = (type === 'entry' && !is0A);
        isSentenceChallengeMode = (type === 'timed');
    }
    if (ladderSession.mode === 'word_shadow' || ladderSession.mode === 'word_choice') {
        const isHard = (type === 'timed' || (type === 'entry' && !is0A));
        const btn = byId('btn-toggle-word-pron');
        if (btn) btn.style.display = isHard ? 'none' : 'flex';
    }
}

function ladderPresentCurrent() {
    const S = ladderSession;
    const c = S.current;
    if (!S.active || !c) return;
    ladderStopFluency(true);
    const pageId = LADDER_PAGE_ID[S.mode];
    const pg = byId(pageId);
    if (pg && !pg.classList.contains('active')) goToStep(pageId);
    ladderApplyStageFlags(LADDER_STAGE_TYPE[c.stage]);
    if (S.kind === 'W') { wordQuestions.push(c.item.ref); wordIndex = wordQuestions.length - 1; displayWordQuestion(); }
    else { questions.push(c.item.ref); currentIndex = questions.length - 1; displayQuestion(); }
    c.startTs = performance.now(); c.displayTs = c.startTs;
    ladderRenderProgress();
    if (c.stage === 3) ladderStartFluency();
}

function ladderShowRewardPop(title, xp, combo) {
    // 2026-12-20 定案：取消答題後 XP 跳字動畫與合成音效
}
function ladderNoteAnswerStarted(method) {
    const c = ladderSession.current;
    if (!ladderSession.active || !c || c.passed) return;
    if (!c.answerStartTs) c.answerStartTs = performance.now();
    if (method) c.answerMethod = method;
}
function ladderNoteDeviceIssue() {
    const c = ladderSession.current;
    if (ladderSession.active && c) c.deviceIssue = true;
}

/* ---------- 答題結果（第 1 階不記任何 XP；中/高記分與冷卻佇列）---------- */
function ladderMarkPassed() {
    const c = ladderSession.current;
    if (!c || c.passed) return;
    c.passed = true;
    const now = performance.now();
    if (c.answerStartTs && c.displayTs) {
        const limitMs = ladderFluencyLimit(c.item, c) * 1000;
        const thinkingMs = Math.min(Math.max(0, c.answerStartTs - c.displayTs), limitMs * 0.5);
        c.elapsedMs = thinkingMs + Math.max(0, now - c.answerStartTs);
    } else {
        c.elapsedMs = now - c.startTs;
    }
    ladderStopFluency(false);
}

function ladderStopFluencyOnSubmit() {
    const c = ladderSession.current;
    if (ladderSession.active && c && c.stage === 3) ladderStopFluency(false);
}

function ladderAdvance() {
    const S = ladderSession;
    const c = S.current;
    if (typeof prepareTypingBoxForNext === 'function') prepareTypingBoxForNext();
    else if (typeof keepTypingFocus === 'function') keepTypingFocus();
    if (typeof isSettlementOpen === 'function' && isSettlementOpen()) return;
    if (!S.active || !c || S.advanceWaiting) return;
    if (typeof lockNextButtonsForAdvance === 'function' && !lockNextButtonsForAdvance()) return;
    const proceed = () => {
        S.advanceWaiting = false;
        if (typeof unlockNextButtonsAfterAdvance === 'function') unlockNextButtonsAfterAdvance();
        if (typeof isSettlementOpen === 'function' && isSettlementOpen()) return;
        if (!S.active || S.current !== c) return;
        ladderStopFluency(true);
        ladderResolveLadderAnswer(c);
        ladderPresentNext();
        if (typeof clearTypingInputKeepFocus === 'function') clearTypingInputKeepFocus();
    };
    if (typeof waitForAnswerSfx === 'function') {
        S.advanceWaiting = true;
        waitForAnswerSfx(1500).then(proceed);
        return;
    }
    proceed();
}

function ladderResolveLadderAnswer(c) {
    const S = ladderSession;
    const it = c.item;
    it.touched = true;
    S.presented++;
    if (c.stage >= 2) {
        S.gradedPresented = (S.gradedPresented || 0) + 1;
        if (it.isReview) S.reviewGradedPresented = (S.reviewGradedPresented || 0) + 1;
        else S.coreGradedPresented = (S.coreGradedPresented || 0) + 1;
    }
    S.lastKey = it.key;
    it.hints += (c.audioPaid ? 1 : 0) + (c.peekPaid ? 1 : 0);

    const mainName = it.isReview ? 'reviewQueue' : 'mainQueue';
    const coolName = it.isReview ? 'reviewCooldownQueue' : 'cooldownQueue';
    S[coolName] = S[coolName] || [];
    S[mainName] = S[mainName] || [];

    // 每答 1 題，同一類冷卻佇列內所有題目倒數 -1
    S[coolName].forEach(q => { q.cooldown = Math.max(0, (q.cooldown || 0) - 1); });

    const isDirect = (S.route === 'direct');
    const clean = c.passed && !c.hintUsed;
    const stage = c.stage; // 1 = 認識(不記XP), 2 = 中難度, 3 = 高難度

    if (isDirect) {
        // 直接挑戰只考第 3 階，每題一次；答錯不再出現，全部做完就結算。
        S.combo = clean ? (S.combo + 1) : 0;
        if (clean) S.bestCombo = Math.max(S.bestCombo, S.combo);
        if (!it.isReview && !it.highAttempted) {
            it.highAttempted = true;
            if (clean) {
                it.highFirstPassed = true;
                S.firstPassHigh++;
            }
        }
        if (!clean) {
            it.wrong++;
            S.totalWrongCount++;
            it.lastWrong = 1;
        } else {
            it.lastWrong = 0;
        }
        if (clean) it.mastered = true;
        else it.review = true;
        if (S.presented % 5 === 0) ladderSaveState();
        return;
    }

    if (clean) {
        it.lastWrong = 0;
        S.combo++;
        S.bestCombo = Math.max(S.bestCombo, S.combo);

        if (stage === 1) {
            // 標準路線關卡不再出第 1 階；若舊流程落到這裡，改以第 2 階重出
            it.lv = 2;
            S[mainName].push(it);
        } else if (stage === 2) {
            if (!it.isReview) {
                if (!it.midAttempted) {
                    it.midAttempted = true;
                    it.midFirstPassed = true;
                    if (isDirect) S.firstPassMid++;
                    else S.practiceFirstMid++;
                } else {
                    if (isDirect) S.retryPassMid++;
                    else S.practiceRetryOrHint++;
                }
            }
            it.mastered = it.isReview ? true : !!it.midFirstPassed; // 熟練＝第 2 階首次無提示答對
        } else if (stage >= 3) {
            if (!it.isReview) {
                if (!it.highAttempted) {
                    it.highAttempted = true;
                    it.highFirstPassed = true;
                    if (isDirect) S.firstPassHigh++;
                    else S.practiceFirstHigh++;
                } else {
                    if (!isDirect) S.practiceRetryOrHint++;
                }
            }
            it.mastered = true;
        }
    } else if (c.passed) {
        // 練習模式使用提示答對：不影響首次答對，記為重出/提示次數，間隔 3 題重出
        it.lastWrong = 1;
        S.combo = 0;
        if (!it.isReview && stage >= 2) {
            if (stage === 2 && !it.midAttempted) it.midAttempted = true;
            if (stage >= 3 && !it.highAttempted) it.highAttempted = true;
            if (!isDirect) S.practiceRetryOrHint++;
        }
        it.retries++;
        if (it.retries >= 2) {
            it.review = true;
        } else {
            it.cooldown = isDirect ? LADDER_RETRY_GAP : ladderRetryCooldown();
            S[coolName].push(it);
        }
    } else {
        // 答錯
        S.combo = 0;
        it.wrong++;
        it.lastWrong = 1;
        S.totalWrongCount++;
        if (!it.isReview && stage >= 2) {
            if (stage === 2 && !it.midAttempted) it.midAttempted = true;
            if (stage >= 3 && !it.highAttempted) it.highAttempted = true;
        }
        it.retries++;

        if (isDirect) {
            // 直接挑戰維持每題一次、答錯不再出現
            it.review = true;
        } else if (it.retries >= 2) {
            // 標準路線：第二次答錯結束該題
            it.review = true;
        } else {
            it.lv = 2;
            it.cooldown = ladderRetryCooldown();
            S[coolName].push(it);
        }
    }

    if (S.presented % 5 === 0) ladderSaveState();
}

function ladderFluencyLimit(item, current) {
    const f = LADDER_FLUENCY;
    const r = item.ref || {};
    const chars = String(r.text || r.fullText || '').replace(/\s/g, '').length;
    const base = (ladderSession.kind === 'W') ? f.wordSec :
        Math.max(f.sentMin, Math.min(f.sentMax, f.sentBase + f.sentPerChar * chars));
    const c = current || ladderSession.current;
    const typed = c && (c.answerMethod === 'type' || c.deviceIssue ||
        (typeof answerInputMode !== 'undefined' && answerInputMode === 'type' && ['shadow','word_shadow'].includes(ladderSession.mode)) ||
        (ladderSession.mode === 'blocks' && typeof blockInputMode !== 'undefined' && blockInputMode === 'type'));
    return typed ? Math.max(base * 3, base + chars * 2) : base;
}

function ladderEndLadderPhase() {
    ladderSession.items.forEach(i => { if (!i.mastered) i.review = true; });
    ladderFinish();
}

/* ---------- 星星判定：直接挑戰看第 3 階首次答對率 100/70/50；標準路線看熟練比例 ---------- */
function ladderComputeStars() {
    const S = ladderSession;
    const N = S.totalItems;
    if (!N) return 0;
    if (S.route === 'direct') {
        const h = S.firstPassHigh;
        if (h === N) return 3;
        if (h / N >= 0.7) return 2;
        if (h / N >= 0.5) return 1;
        return 0;
    }
    // 標準路線：依第 2 階首次無提示熟練比例給星（>=90% 3星, >=80% 2星, >=60% 1星）
    const pct = ladderMasteryPercent();
    if (pct >= 90) return 3;
    if (pct >= 80) return 2;
    if (pct >= 60) return 1;
    return 0;
}

function ladderMasteryPercent() {
    const S = ladderSession;
    return S.totalItems ? Math.round(ladderCoreItems().filter(i => i.mastered).length / S.totalItems * 100) : 0;
}
function ladderFinalScore() {
    const stars = ladderComputeStars();
    if (ladderSession.route === 'direct') {
        return stars >= 3 ? 100 : (stars === 2 ? 80 : (stars === 1 ? 60 : Math.min(50, ladderMasteryPercent())));
    }
    return ladderMasteryPercent();
}

function ladderSettlementInfo() {
    const S = ladderSession;
    const reviews = ladderReviewItems();
    return {
        mastered: ladderCoreItems().filter(i => i.mastered).length, total: S.totalItems,
        review: ladderCoreItems().filter(i => i.review).length,
        reviewTotal: reviews.length, reviewMastered: reviews.filter(i => i.mastered).length,
        hints: S.hintsUsedTotal, route: S.route,
        firstPassMid: S.firstPassMid, firstPassHigh: S.firstPassHigh, retryPassMid: S.retryPassMid,
        practiceFirstMid: S.practiceFirstMid, practiceFirstHigh: S.practiceFirstHigh, practiceRetryOrHint: S.practiceRetryOrHint,
        totalWrongCount: S.totalWrongCount,
        sessionXp: S.sessionXp, xpPenalty: 0, firstMastered: S.firstMasteredCount, bestCombo: S.bestCombo
    };
}

function ladderRenderSettlement(info) {
    const box = byId('ld-settle-extra');
    if (!box) return;
    if (!info) { box.style.display = 'none'; box.innerHTML = ''; return; }
    const lines = [`🧠 熟練 ${info.mastered} / ${info.total} 題（${info.route === 'direct' ? '挑戰模式' : '練習模式'}）`];
    if (info.route === 'direct') {
        lines.push(`🎯 第 3 階首次答對：${info.firstPassHigh}/${info.total}`);
    } else {
        lines.push(`📘 練習首次無提示：第 2 階 ${info.practiceFirstMid}/${info.total}`);
        if (info.isDecayFallback) lines.push(`⚠️ 已進入熟練衰減階段，改發保底獎勵`);
    }
    lines.push(`💡 使用提示點 ${info.hints} 個`);
    if (info.bestCombo >= 2) lines.push(`🔥 最高 ${info.bestCombo} 連擊`);
    if (info.reviewTotal) lines.push(`🔁 複習題完成 ${info.reviewMastered} / ${info.reviewTotal} 題`);
    if (info.review) lines.push(`📌 待複習 ${info.review} 題（下次同題型新關會再出現）`);
    box.innerHTML = lines.map(t => `<div>${ladderEsc(t)}</div>`).join('');
    box.style.display = 'block';
    const heartBtn = byId('btn-settlement-heart-help');
    if (heartBtn) heartBtn.style.display = (typeof getHearts === 'function' && getHearts() <= 0) ? 'block' : 'none';
}

async function ladderFinish() {
    const S = ladderSession;
    if (!S.active || S.finishing) return;
    S.finishing = true;
    S.phase = 'done';
    ladderStopFluency(true);
    const askedCore = ladderCoreItems().filter(i => i.touched).length;
    if (askedCore > 0) S.totalItems = askedCore;
    S.result = { stars: ladderComputeStars() };
    if (S.route === 'direct' && S.result.stars === 0 && typeof consumeHeartForDirectFail === 'function') await consumeHeartForDirectFail();
    await ladderSaveState();
    totalChallengeQuestions = S.totalItems;
    activeChallengeType = (S.route === 'direct') ? 'ladderd' : 'ladder';
    await finishCurrentChallenge();
}

function ladderPostFinish() {
    ladderResetSession();
    activeChallengeType = 'practice';
}
function ladderAbort() {
    const S = ladderSession;
    if (!S.active) return;
    if (typeof hideTapToListenButton === 'function') hideTapToListenButton(true);
    ladderStopFluency(true);
    if (S.route === 'direct' && S.presented > 0 && typeof consumeHeartForDirectFail === 'function') consumeHeartForDirectFail();
    if (S.items && S.items.some(i => i.touched)) ladderSaveState();
    ladderResetSession();
    activeChallengeType = 'practice';
}

/* ---------- 提示點與支援規則 ---------- */
function ladderSupportNow() {
    const S = ladderSession;
    const tbl = LADDER_SUPPORT[S.mode] || LADDER_SUPPORT.shadow;
    const stage = S.current ? S.current.stage : 1;
    return tbl[stage] || tbl[1];
}
function ladderSpendHint(kind) {
    const S = ladderSession;
    const c = S.current;
    if (S.hintPoints <= 0) {
        S.hintBuys = S.hintBuys || 0;
        const price = kind === 'peek' ? 100 : 50;
        if (S.hintBuys >= 2) { showCoinToast('本場額外提示已買滿 2 次，這題靠自己加油！'); return false; }
        if (typeof getUserCoins !== 'function' || getUserCoins() < price) { showCoinToast(`提示點用完了，額外提示需要 ${price} 金幣`); return false; }
        if (!confirm(`提示點用完了，用 ${price} 金幣買這次提示？（本場最多買 2 次）`)) return false;
        S.hintBuys++;
        if (typeof addCoins === 'function') addCoins(-price);
        S.hintsUsedTotal++;
        c.hintUsed = true;
        if (kind === 'audio') c.audioPaid = true; else c.peekPaid = true;
        ladderRenderProgress();
        return true;
    }
    S.hintPoints--;
    S.hintsUsedTotal++;
    c.hintUsed = true;
    if (kind === 'audio') c.audioPaid = true; else c.peekPaid = true;
    ladderRenderProgress();
    showCoinToast(`💡 使用 1 個提示點（剩 ${S.hintPoints}）`);
    return true;
}

const LADDER_AUDIO_BTN_ID = { shadow: 'btn-play-audio', word_shadow: 'btn-word-shadow-play-audio', word_choice: 'btn-word-choice-play', blocks: 'btn-play-block-audio' };
function ladderGreyAudioBtn() {
    const btn = byId(LADDER_AUDIO_BTN_ID[ladderSession.mode]);
    if (btn) { btn.disabled = true; btn.classList.add('ld-audio-used'); }
}
function ladderAuthorizeAudio(kind) {
    if (!ladderSession.active || !ladderSession.current) return true;
    if (kind !== 'press' && kind !== 'auto') return true;
    if (isCurrentQuestionAnswered) return true;
    const S = ladderSession, c = S.current;
    const sup = ladderSupportNow();
    if (kind === 'auto') return !!sup.auto;
    if (S.route === 'direct' && c.stage >= 2) {
        if (c.audioPressUsed) return false;
        c.audioPressUsed = true;
        ladderGreyAudioBtn();
        return true;
    }
    if (sup.audio !== 'paid') return true;
    if (c.audioPaid) return true;
    return ladderSpendHint('audio');
}
function ladderAuthorizePeek(card) {
    if (!ladderSession.active || !ladderSession.current) return true;
    if (card.classList.contains('peek-open')) return true;
    if (isCurrentQuestionAnswered) return true;
    const sup = ladderSupportNow();
    if (sup.peek !== 'paid') return true;
    if (ladderSession.current.peekPaid) return true;
    return ladderSpendHint('peek');
}

/* ---------- 流利計時條 ---------- */
function ladderStopFluency(hide) {
    if (ladderFluencyTimer) { clearInterval(ladderFluencyTimer); ladderFluencyTimer = null; }
    if (hide) {
        Object.keys(LADDER_TIMER_KEY).forEach(m => {
            const k = LADDER_TIMER_KEY[m];
            const b = byId('lbl-timer-' + k);
            const w = byId('bar-wrapper-' + k);
            if (b) b.style.display = 'none';
            if (w) w.style.display = 'none';
        });
    }
}
function ladderStartFluency() {
    const S = ladderSession;
    const c = S.current;
    if (!c) return;
    const k = LADDER_TIMER_KEY[S.mode];
    const badge = byId('lbl-timer-' + k);
    const wrap = byId('bar-wrapper-' + k);
    const bar = byId('bar-progress-' + k);
    if (!badge || !wrap || !bar) return;
    const limit = ladderFluencyLimit(c.item, c);
    const displayLimit = limit * 2;
    const t0 = performance.now();
    badge.style.display = 'none';
    badge.innerText = '';
    wrap.style.display = 'block';
    const tick = () => {
        if (!ladderSession.active || ladderSession.current !== c) { ladderStopFluency(false); return; }
        const elapsed = (performance.now() - t0) / 1000;
        const left = Math.max(0, displayLimit - elapsed);
        bar.style.width = (left / displayLimit * 100) + '%';
        bar.style.background = elapsed > limit ? '#ef4444' : '';
    };
    tick();
    ladderFluencyTimer = setInterval(() => { if (c.passed) { ladderStopFluency(false); return; } tick(); }, 100);
}

/* ---------- 作答畫面進度 ---------- */
function ladderRenderProgress() {
    const S = ladderSession;
    if (!S.active) return;
    const mode = S.mode;
    const c = S.current;
    const mastered = ladderCoreItems().filter(i => i.mastered).length;
    const hintsOn = (mode !== 'word_choice');
    const label = byId(LADDER_PROGRESS_ID[mode]);
    if (label) {
        label.innerText = `熟練 ${mastered}/${S.totalItems}` + (hintsOn ? `　💡${S.hintPoints}` : '');
    }
    const titleEl = byId(LADDER_TITLE_ID[mode]);
    if (titleEl) titleEl.innerText = `${LADDER_TITLE_NAME[mode]}${c && c.item && c.item.isReview ? '・複習' : ''}`;

    const page = byId(LADDER_PAGE_ID[mode]);
    const card = page ? page.querySelector('.sl-card') : null;
    if (!card) return;
    let dots = card.querySelector('.ld-stage-dots');
    if (!dots) {
        dots = document.createElement('span');
        dots.className = 'ld-stage-dots';
        dots.innerHTML = '<i class="s1"></i><i class="s2"></i><i class="s3"></i>';
        card.appendChild(dots);
    }
    const stage = c ? c.stage : 1;
    dots.querySelectorAll('i').forEach((d, idx) => d.classList.toggle('on', (idx + 1) <= stage));

    const sup = ladderSupportNow();
    const audioBtn = byId(LADDER_AUDIO_BTN_ID[mode]);
    if (audioBtn) {
        const hideAudio = (mode === 'word_shadow' && S.route === 'direct' && c && c.stage !== 2);
        if (hideAudio) audioBtn.style.display = 'none';
        const usedOnce = !!(c && c.audioPressUsed);
        audioBtn.disabled = usedOnce;
        audioBtn.classList.toggle('ld-audio-used', usedOnce);
    }
    card.classList.toggle('ld-paid-audio', sup.audio === 'paid' && !(c && c.audioPaid));
    card.classList.toggle('ld-paid-peek', sup.peek === 'paid' && !(c && c.peekPaid));
}

/* ---------- 熱身 / 教學卡頁面 ---------- */
function ladderShowCardPage(list, opts) {
    ladderCards = { list: list, i: 0, mode: opts.mode, onDone: opts.onDone };
    ladderStopFluency(true);
    goToStep('step-quiz-ld-card');
    ladderCardRender();
}
function ladderCardInfo(item) {
    const r = item.ref || {};
    if (ladderSession.kind === 'W') {
        const pron = r.kr_pron ? `[${r.kr_pron}]` : (r.romanization ? `[${r.romanization}]` : '');
        const pos = r.pos ? `(${r.pos}) ` : '';
        return { text: r.text || '', sub: (pos + pron).trim(), trans: getWordTranslation(r) || '', audio: r.audio_url, speak: r.text || '' };
    }
    if (ladderSession.kind === 'B') return { text: r.fullText || '', sub: '', trans: r.translation || '', audio: r.audioUrl, speak: r.voice || r.fullText || '' };
    return { text: r.text || '', sub: '', trans: r.translation || '', audio: r.audioUrl, speak: r.text || '' };
}
function ladderCardRender() {
    const c = ladderCards;
    const item = c.list[c.i];
    if (!item) return;
    const info = ladderCardInfo(item);
    const isW = ladderSession.kind === 'W';
    const page = byId('step-quiz-ld-card');
    byId('ld-card-title').innerText = (c.mode === 'teach') ? '先記一下這一題' : (item.isReview ? '熱身：複習題先看一遍' : '熱身：先看一遍');
    byId('ld-card-progress').innerText = `${c.i + 1} / ${c.list.length}`;
    byId('ld-card-text').innerText = info.text;
    byId('ld-card-sub').innerText = info.sub;
    byId('ld-card-trans').innerText = info.trans;
    const tSlot = page.querySelector('.sl-slot-target');
    const rSlot = page.querySelector('.sl-slot-trans');
    if (tSlot) tSlot.classList.toggle('sl-word', isW);
    if (rSlot) rSlot.classList.toggle('sl-word', isW);
    const last = (c.i >= c.list.length - 1);
    byId('ld-card-prev').style.visibility = (c.i === 0) ? 'hidden' : 'visible';
    byId('ld-card-next').innerHTML = last
        ? (c.mode === 'teach' ? '我記住了' : '開始挑戰')
        : '下一張 <i class="fa-solid fa-arrow-right"></i>';
    byId('ld-card-skip').style.display = (c.mode === 'teach') ? 'none' : 'inline-block';
    setTimeout(ladderCardPlay, 250);
}
function ladderCardPlay() {
    const item = ladderCards.list[ladderCards.i];
    if (!item) return;
    const info = ladderCardInfo(item);
    playAudioOrTTS(info.audio, info.speak, 0.85);
}
function ladderCardMove(d) {
    const c = ladderCards;
    const ni = c.i + d;
    if (ni < 0) return;
    if (ni >= c.list.length) { ladderCardSkip(); return; }
    c.i = ni;
    ladderCardRender();
}
function ladderCardSkip() {
    const done = ladderCards.onDone;
    ladderCards.onDone = null;
    if (done) done();
}
