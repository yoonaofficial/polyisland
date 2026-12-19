/*
 * 01-performance.js — 共用效能基礎設施（首屏載入）
 *
 * 負責：
 * 1. DOM 元素快取、只在內容真的改變時寫入 DOM。
 * 2. requestAnimationFrame 合併同一幀的重複渲染工作。
 * 3. 題庫索引：地圖與各模式用 Map 查 level/unit/lesson，不再反覆掃描全部資料。
 * 4. 功能模組延遲載入：語音與各學習模式只在使用者要進入時才下載/解析。
 *
 * 修改原則：
 * - 新增學習模式時，先在 FEATURE_MODULES 登記檔案，再到 challenge-flow.js 接入口。
 * - 不要在這裡放單一模式的玩法邏輯；這裡只放跨功能共用工具。
 * - 全域函式名稱刻意保留舊版命名，讓 index.html 的 onclick 不必大改。
 */

/* ---------- DOM 快取與「有變才寫」 ---------- */
const __byIdCache = new Map();

function byId(id) {
    let el = __byIdCache.get(id);
    if (!el || !el.isConnected) {
        el = document.getElementById(id);
        if (el) __byIdCache.set(id, el);
        else __byIdCache.delete(id);
    }
    return el;
}

function setText(el, value) {
    if (!el) return;
    const text = value === null || value === undefined ? '' : String(value);
    if (el.textContent !== text) el.textContent = text;
}

function setHtmlIfChanged(el, html) {
    if (!el) return;
    // 同時核對目前 DOM，避免其他程式用 innerText/replaceChildren 改過後誤判為未變。
    if (el.__lastHtmlInput === html && el.innerHTML === el.__lastHtmlSerialized) return;
    el.innerHTML = html;
    el.__lastHtmlInput = html;
    el.__lastHtmlSerialized = el.innerHTML;
}

function setDisplay(el, display) {
    if (el && el.style.display !== display) el.style.display = display;
}

function setClass(el, className, enabled) {
    if (!el) return;
    if (el.classList.contains(className) !== !!enabled) {
        el.classList.toggle(className, !!enabled);
    }
}

let __gearDropdowns = null;
function closeGearDropdowns(exceptId = null) {
    if (!__gearDropdowns) __gearDropdowns = Array.from(document.querySelectorAll('.gear-dropdown'));
    __gearDropdowns.forEach(d => {
        if (d.id !== exceptId) setClass(d, 'show', false);
    });
}

/* ---------- 同一幀只做一次 ---------- */
const __frameJobs = new Map();

function scheduleFrame(key, job) {
    if (__frameJobs.has(key)) {
        __frameJobs.set(key, job);
        return;
    }
    __frameJobs.set(key, job);
    requestAnimationFrame(() => {
        const latestJob = __frameJobs.get(key);
        __frameJobs.delete(key);
        if (latestJob) latestJob();
    });
}

function runWhenIdle(job, timeout = 2000) {
    if ('requestIdleCallback' in window) {
        return window.requestIdleCallback(job, { timeout });
    }
    return window.setTimeout(job, Math.min(timeout, 500));
}

function sampleUnique(values, count, exclude = null) {
    const list = values || [];
    if (!list.length || count <= 0) return [];
    const result = [];
    const seen = new Set(exclude ? [exclude] : []);
    // 先用隨機索引抽樣，避免每題都掃描/洗牌整個單字池。
    const maxAttempts = Math.min(list.length * 3, 300);
    for (let attempt = 0; attempt < maxAttempts && result.length < count; attempt++) {
        const value = list[Math.floor(Math.random() * list.length)];
        if (!value || seen.has(value)) continue;
        seen.add(value);
        result.push(value);
    }
    // 候選值很少或重複很多時，再線性補齊，確保題目選項數量正確。
    if (result.length < count) {
        for (const value of list) {
            if (!value || seen.has(value)) continue;
            seen.add(value);
            result.push(value);
            if (result.length >= count) break;
        }
    }
    return result;
}

/* ---------- 題庫索引 ---------- */
let dataVersion = 0;
let roadmapVersion = 0;
let dataIndex = null;

function bumpRoadmapVersion() {
    roadmapVersion++;
}

// 各題庫表可能混用 01 與 1（例如單字表 unit_id/lesson 補零、句子表沒有），索引一律正規化，
// 避免同一單元被拆成兩個、或單字關查不到題目而退回舊模式。
function __normNumKey(value) {
    const s = String(value ?? '').trim();
    return /^\d+$/.test(s) ? String(Number(s)) : s;
}

function __itemKey(level, unitId, lesson) {
    return `${normalizeLevelStr(level)}|${__normNumKey(unitId)}|${__normNumKey(lesson)}`;
}

function __sortedNumeric(values) {
    return Array.from(values).filter(Boolean).sort((a, b) => Number(a) - Number(b));
}

function rebuildDataIndexes() {
    const datasets = {
        shadow: rawShadowData || [],
        blocks: rawBlocksData || [],
        grammar: globalGrammarData || [],
        dialogue: rawDialogueData || [],
        word: rawWordData || []
    };

    const byDataset = {};
    const levelUnits = new Map();       // level -> Set(unit)
    const unitLessons = new Map();      // level|unit -> Set(lesson)
    const availability = new Map();     // level|unit|lesson -> Set(mode)
    const wordLevelUnits = new Map();
    const wordUnitLessons = new Map();
    const firstGrammarByLevel = new Map();
    const wordChoiceValues = { zh: new Set(), en: new Set(), ja: new Set(), pron: new Set() };

    Object.keys(datasets).forEach(name => { byDataset[name] = new Map(); });

    const addToSetMap = (map, key, value) => {
        if (!value) return;
        let set = map.get(key);
        if (!set) {
            set = new Set();
            map.set(key, set);
        }
        set.add(String(value));
    };

    const addAvailability = (key, mode) => addToSetMap(availability, key, mode);

    Object.entries(datasets).forEach(([datasetName, list]) => {
        (Array.isArray(list) ? list : []).forEach(item => {
            const level = normalizeLevelStr(getItemField(item, 'level'));
            const unitId = __normNumKey(getItemField(item, 'unit_id'));
            const lesson = __normNumKey(getItemField(item, 'lesson'));
            if (!level || !unitId || !lesson) return;

            const key = __itemKey(level, unitId, lesson);
            let bucket = byDataset[datasetName].get(key);
            if (!bucket) {
                bucket = [];
                byDataset[datasetName].set(key, bucket);
            }
            bucket.push(item);

            addToSetMap(levelUnits, level, unitId);
            addToSetMap(unitLessons, `${level}|${unitId}`, lesson);

            if (datasetName === 'grammar') {
                const valid = !!((item.dialogs && item.dialogs.length) || (item.quizzes && item.quizzes.length));
                if (valid) {
                    addAvailability(key, 'grammar');
                    if (!firstGrammarByLevel.has(level)) firstGrammarByLevel.set(level, item);
                }
            } else if (datasetName === 'dialogue') {
                if ((item.a1 && String(item.a1).trim()) || (item.b1 && String(item.b1).trim())) {
                    addAvailability(key, 'sentence_chat');
                }
            } else if (datasetName === 'word') {
                addAvailability(key, 'word_shadow');
                addAvailability(key, 'word_choice');
                addToSetMap(wordLevelUnits, level, unitId);
                addToSetMap(wordUnitLessons, `${level}|${unitId}`, lesson);
                const zh = String(item.zh_tw || item.zh || '').trim();
                const en = String(item.en || item.zh_tw || item.zh || '').trim();
                const ja = String(item.ja || item.jp || item.zh_tw || item.zh || '').trim();
                const pron = String(item.kr_pron || item.text || '').trim();
                if (zh) wordChoiceValues.zh.add(zh);
                if (en) wordChoiceValues.en.add(en);
                if (ja) wordChoiceValues.ja.add(ja);
                if (pron) wordChoiceValues.pron.add(pron);
            } else if (datasetName === 'shadow') {
                addAvailability(key, 'shadow');
            } else if (datasetName === 'blocks') {
                addAvailability(key, 'blocks');
            }
        });
    });

    const availabilitySignature = Array.from(availability.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, modes]) => `${key}:${Array.from(modes).sort().join(',')}`)
        .join(';');

    dataIndex = {
        byDataset,
        levelUnits,
        unitLessons,
        availability,
        wordLevelUnits,
        wordUnitLessons,
        firstGrammarByLevel,
        wordChoiceValues: {
            zh: Array.from(wordChoiceValues.zh),
            en: Array.from(wordChoiceValues.en),
            ja: Array.from(wordChoiceValues.ja),
            pron: Array.from(wordChoiceValues.pron)
        },
        availabilitySignature,
        counts: Object.fromEntries(Object.entries(datasets).map(([name, list]) => [name, Array.isArray(list) ? list.length : 0]))
    };
    dataVersion++;
    return dataIndex;
}

function ensureDataIndexes() {
    if (!dataIndex) rebuildDataIndexes();
    return dataIndex;
}

function getIndexedItems(datasetName, level, unitId, lesson) {
    const index = ensureDataIndexes();
    const bucket = index.byDataset[datasetName]?.get(__itemKey(level, unitId, lesson));
    return bucket ? bucket.slice() : [];
}

function getLevelUnits(level) {
    const index = ensureDataIndexes();
    return __sortedNumeric(index.levelUnits.get(normalizeLevelStr(level)) || []);
}

function getUnitLessons(level, unitId) {
    const index = ensureDataIndexes();
    return __sortedNumeric(index.unitLessons.get(`${normalizeLevelStr(level)}|${__normNumKey(unitId)}`) || []);
}

function hasIndexedMode(mode, level, unitId, lesson) {
    const index = ensureDataIndexes();
    return !!index.availability.get(__itemKey(level, unitId, lesson))?.has(mode);
}

function getWordUnits(level) {
    const index = ensureDataIndexes();
    return __sortedNumeric(index.wordLevelUnits.get(normalizeLevelStr(level)) || []);
}

function getWordLessons(level, unitId) {
    const index = ensureDataIndexes();
    return __sortedNumeric(index.wordUnitLessons.get(`${normalizeLevelStr(level)}|${__normNumKey(unitId)}`) || []);
}

function findGrammarItem(level, unitId = null, lesson = null) {
    const index = ensureDataIndexes();
    const normalized = normalizeLevelStr(level);
    if (unitId !== null && lesson !== null) {
        const items = getIndexedItems('grammar', normalized, unitId, lesson);
        return items.find(item => (item.dialogs && item.dialogs.length) || (item.quizzes && item.quizzes.length)) || null;
    }
    return index.firstGrammarByLevel.get(normalized) || null;
}

/* ---------- 延遲載入功能模組 ---------- */
const FEATURE_MODULES = {
    shared: [
        'js/services/audio.js',
        'js/services/speech-recognition.js',
        'js/features/answer-layout.js'
    ],
    grammar: [
        'js/services/audio.js',
        'js/services/speech-recognition.js',
        'js/features/answer-layout.js',
        'js/features/grammar.js'
    ],
    trace: [
        'js/services/audio.js',
        'js/services/speech-recognition.js',
        'js/features/answer-layout.js',
        'js/alphabet-trace-data.js',
        'js/features/trace.js'
    ],
    word: [
        'js/services/audio.js',
        'js/services/speech-recognition.js',
        'js/features/answer-layout.js',
        'js/features/ladder.js',
        'js/features/word.js'
    ],
    sentence: [
        'js/services/audio.js',
        'js/services/speech-recognition.js',
        'js/features/answer-layout.js',
        'js/features/ladder.js',
        'js/features/sentence-quiz.js'
    ],
    dialogue: [
        'js/services/audio.js',
        'js/services/speech-recognition.js',
        'js/features/answer-layout.js',
        'js/features/dialogue.js'
    ],
    ladder: [
        'js/features/ladder.js'
    ],
    flashcard: [
        'js/services/audio.js',
        'js/features/flashcard.js'
    ],
    traceData: [
        'js/alphabet-trace-data.js'
    ]
};

const __scriptLoadPromises = new Map();
const __featureLoadPromises = new Map();

function loadScriptOnce(src) {
    if (__scriptLoadPromises.has(src)) return __scriptLoadPromises.get(src);

    const promise = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = false;
        script.onload = () => resolve(src);
        script.onerror = () => {
            __scriptLoadPromises.delete(src);
            script.remove();
            reject(new Error(`無法載入 ${src}`));
        };
        document.body.appendChild(script);
    });
    __scriptLoadPromises.set(src, promise);
    return promise;
}

function ensureFeature(featureName) {
    if (!FEATURE_MODULES[featureName]) return Promise.resolve();
    if (__featureLoadPromises.has(featureName)) return __featureLoadPromises.get(featureName);

    const promise = (async () => {
        // 依序載入，避免功能檔先執行、共用語音檔還沒定義函式。
        for (const src of FEATURE_MODULES[featureName]) {
            await loadScriptOnce(src);
        }
    })().catch(error => {
        __featureLoadPromises.delete(featureName);
        throw error;
    });

    __featureLoadPromises.set(featureName, promise);
    return promise;
}

function preloadFeature(featureName) {
    if (!featureName || !FEATURE_MODULES[featureName]) return;
    ensureFeature(featureName).catch(error => console.warn('預載功能模組失敗:', error));
}

function featureForMode(mode) {
    if (mode === 'grammar') return 'grammar';
    if (mode === 'trace') return 'trace';
    if (mode === 'word_shadow' || mode === 'word_choice') return 'word';
    if (mode === 'shadow' || mode === 'blocks') return 'sentence';
    if (mode === 'sentence_chat') return 'dialogue';
    return 'shared';
}

function preloadFeatureForMode(mode) {
    preloadFeature(featureForMode(mode));
}

function scheduleSharedPreload() {
    const connection = navigator.connection || {};
    if (connection.saveData) return;
    runWhenIdle(() => preloadFeature('shared'), 3000);
}

/*
 * 延遲載入前的輕量 stub。
 * 首屏的導覽/結算可能呼叫這些函式；真正的 audio/speech/answer-layout 載入後，
 * 同名 function declaration 會覆蓋 stub，呼叫端不需改寫。
 */
var playSfx = function () {};
var stopSpeechRecognition = function () {};
var revokeUserAudioUrl = function () {};
var refreshPeekCards = function () {};

/*
 * Ladder 延遲載入前的輕量狀態/stub。
 * 地圖進度環、結算與畫面切換在首屏就可能讀到這些名稱；
 * 真正的 features/ladder.js 載入後會覆蓋同名函式並重置 ladderSession。
 */
var LADDER_ENABLED = !/[?&]ladder=0(&|$)/.test(location.search);
var LADDER_MODES = ['shadow', 'word_shadow', 'word_choice', 'blocks'];
var ladderSession = { active: false, current: null, phase: 'idle' };
var ladderRenderSettlement = function () {};
var ladderSupportNow = function () { return { audio: 'free', peek: 'free', auto: false }; };
var ladderAuthorizePeek = function () { return true; };
var ladderAbort = function () {};
function ladderLessonKey(lesson, mode, unitId) {
    return `${currentConfig.category}_${currentConfig.level}_${unitId || currentConfig.unit_id}_${lesson}_${mode}`;
}
