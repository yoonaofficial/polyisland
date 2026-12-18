/*
 * api-data.js — Google Apps Script 題庫 API、快取與背景更新（首屏載入）
 *
 * 載入策略（stale-while-revalidate）：
 * 1. 有本機快取時先用快取畫地圖，不讓使用者等五支 API。
 * 2. 快取超過 10 分鐘或呼叫端要求更新時，背景抓新資料；完成後只在地圖結構改變時重畫地圖。
 * 3. 沒有快取時才等待網路。forceClearAndSync() 是唯一會清快取並等待最新資料的入口。
 *
 * 修改 API action 或新增資料集時，同步檢查：
 * - core/00-state-config.js 的全域資料陣列
 * - core/01-performance.js 的 rebuildDataIndexes()
 * - docs/ARCHITECTURE.md 的資料流
 */

const CATEGORY_CACHE_TTL_MS = 10 * 60 * 1000;
const __gasInFlight = new Map();
const __categoryRefreshInFlight = new Map();
const __categoryLastNetworkAt = new Map();
let __loadedCategory = null;
let __loadedCategorySignature = '';

function __parseGasText(text) {
    const clean = String(text || '').trim();
    if (clean.startsWith('{') || clean.startsWith('[')) return JSON.parse(clean);
    const match = clean.match(/^[a-zA-Z0-9_]+\s*\(([\s\S]*)\)\s*;?$/);
    if (match && match[1]) return JSON.parse(match[1]);
    return null;
}

async function __requestGASOnce(apiUrl, actionName, extraParams, forceNetwork) {
    const url = new URL(apiUrl);
    if (actionName) url.searchParams.set('action', actionName);
    // 一般請求不再用 Date.now() 打破快取；只有明確強制更新才加時間參數。
    if (forceNetwork) url.searchParams.set('t', Date.now());

    if (extraParams) {
        const clean = extraParams.startsWith('&') ? extraParams.slice(1) : extraParams;
        new URLSearchParams(clean).forEach((value, key) => url.searchParams.set(key, value));
    }

    try {
        const res = await fetch(url.toString(), {
            method: 'GET',
            redirect: 'follow',
            cache: forceNetwork ? 'no-store' : 'default'
        });
        if (res.ok) {
            const parsed = __parseGasText(await res.text());
            if (parsed) return parsed;
        }
    } catch (error) {
        console.warn('GAS fetch 失敗，改用 JSONP:', error);
    }

    return new Promise((resolve, reject) => {
        const callbackName = 'gas_cb_' + Date.now() + Math.floor(Math.random() * 100000);
        const script = document.createElement('script');
        let settled = false;

        const cleanup = () => {
            window.clearTimeout(timeoutId);
            delete window[callbackName];
            script.remove();
        };
        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            cleanup();
            fn(value);
        };
        const timeoutId = window.setTimeout(() => {
            finish(reject, new Error('API 連線逾時，請確認網路！'));
        }, 20000);

        window[callbackName] = data => finish(resolve, data);
        script.onerror = () => finish(reject, new Error('API 連線失敗，請確認網路！'));
        url.searchParams.set('prefix', callbackName);
        script.src = url.toString();
        document.body.appendChild(script);
    });
}

function requestGAS(apiUrl, actionName = '', extraParams = '', options = {}) {
    const forceNetwork = !!options.forceNetwork;
    const key = `${apiUrl}|${actionName}|${extraParams}`;
    if (!forceNetwork && __gasInFlight.has(key)) return __gasInFlight.get(key);

    const promise = __requestGASOnce(apiUrl, actionName, extraParams, forceNetwork)
        .finally(() => {
            if (__gasInFlight.get(key) === promise) __gasInFlight.delete(key);
        });
    if (!forceNetwork) __gasInFlight.set(key, promise);
    return promise;
}

function __categoryCacheKey(cat) {
    return `category_data_v2_${cat}`;
}

function __readJsonCache(key) {
    try {
        return JSON.parse(localStorage.getItem(key) || 'null');
    } catch (error) {
        return null;
    }
}

function __readCategoryCache(cat) {
    const combined = __readJsonCache(__categoryCacheKey(cat));
    if (combined && combined.data && (combined.data.shadow || combined.data.blocks)) {
        return {
            savedAt: Number(combined.savedAt) || 0,
            data: {
                shadow: combined.data.shadow || [],
                blocks: combined.data.blocks || [],
                grammar: combined.data.grammar || [],
                dialogue: combined.data.dialogue || [],
                word: combined.data.word || []
            }
        };
    }

    // 相容舊版四個 cache key；讀到後下次寫入會合併成 v2，減少 JSON.parse 次數。
    const legacyAll = __readJsonCache(`all_data_${cat}`);
    if (!legacyAll || !(legacyAll.shadow || legacyAll.blocks)) return null;
    return {
        savedAt: 0,
        data: {
            shadow: legacyAll.shadow || [],
            blocks: legacyAll.blocks || [],
            grammar: __readJsonCache(`grammar_data_${cat}`) || [],
            dialogue: __readJsonCache(`dialogue_data_${cat}`) || [],
            word: __readJsonCache(`word_data_${cat}`) || []
        }
    };
}

function __scheduleCategoryCacheWrite(cat, data) {
    const payload = JSON.stringify({ savedAt: Date.now(), data });
    runWhenIdle(() => {
        try {
            localStorage.setItem(__categoryCacheKey(cat), payload);
            // v2 寫入成功後清掉舊 key，避免同一份題庫佔兩份空間。
            ['all_data_', 'grammar_data_', 'dialogue_data_', 'word_data_'].forEach(prefix => {
                localStorage.removeItem(prefix + cat);
            });
        } catch (error) {
            console.warn('題庫快取寫入失敗（可能是瀏覽器空間不足）:', error);
        }
    }, 3000);
}

function __applyCategoryData(cat, data, options = {}) {
    rawShadowData = Array.isArray(data.shadow) ? data.shadow : [];
    rawBlocksData = Array.isArray(data.blocks) ? data.blocks : [];
    globalGrammarData = Array.isArray(data.grammar) ? data.grammar : [];
    rawDialogueData = Array.isArray(data.dialogue) ? data.dialogue : [];
    rawWordData = Array.isArray(data.word) ? data.word : [];

    const previousSignature = __loadedCategorySignature;
    const index = rebuildDataIndexes();
    __loadedCategory = cat;
    __loadedCategorySignature = index.availabilitySignature;
    bumpRoadmapVersion();

    renderLevelMenu();

    const roadmapVisible = byId('step-lesson')?.classList.contains('active');
    const structureChanged = previousSignature !== __loadedCategorySignature;
    if (roadmapVisible && currentConfig.category === cat && (options.forceRoadmapRender || structureChanged)) {
        renderAllLessonsForLevel(currentConfig.level);
    }
    return index;
}

async function __fetchCategoryData(cat, forceNetwork, fallbackData = null) {
    const targetApi = API_URLS[cat];
    const requests = [
        ['shadow', 'getLanguageData'],
        ['blocks', 'getBlocksData'],
        ['grammar', 'getGrammarData'],
        ['dialogue', 'getDialogueData'],
        ['word', 'getWordData']
    ];

    const results = await Promise.all(requests.map(async ([name, action]) => {
        try {
            const response = await requestGAS(targetApi, action, '', { forceNetwork });
            if (response && response.status === 'success') return [name, response.data || []];
        } catch (error) {
            console.warn(`載入 ${action} 失敗:`, error);
        }
        // 單一資料集失敗時保留快取，不要把整個地圖洗成空白。
        return [name, fallbackData?.[name] || []];
    }));

    __categoryLastNetworkAt.set(cat, Date.now());
    return Object.fromEntries(results);
}

function __refreshCategoryInBackground(cat, fallbackData) {
    if (__categoryRefreshInFlight.has(cat)) return __categoryRefreshInFlight.get(cat);

    const promise = (async () => {
        const freshData = await __fetchCategoryData(cat, false, fallbackData);
        if (currentConfig.category !== cat) {
            __scheduleCategoryCacheWrite(cat, freshData);
            return freshData;
        }
        __applyCategoryData(cat, freshData);
        __scheduleCategoryCacheWrite(cat, freshData);
        return freshData;
    })().catch(error => {
        console.warn(`背景更新 ${cat} 題庫失敗，繼續使用快取:`, error);
        return fallbackData;
    }).finally(() => {
        if (__categoryRefreshInFlight.get(cat) === promise) __categoryRefreshInFlight.delete(cat);
    });

    __categoryRefreshInFlight.set(cat, promise);
    return promise;
}

async function forceClearAndSync() {
    const cat = currentConfig.category;
    try {
        localStorage.removeItem(__categoryCacheKey(cat));
        ['all_data_', 'grammar_data_', 'dialogue_data_', 'word_data_'].forEach(prefix => {
            localStorage.removeItem(prefix + cat);
        });
    } catch (error) {}

    showIslandLoading('快取清除完成，正在同步最新島嶼地圖...', 40);
    try {
        const freshData = await __fetchCategoryData(cat, true, null);
        __applyCategoryData(cat, freshData, { forceRoadmapRender: true });
        __scheduleCategoryCacheWrite(cat, freshData);
    } finally {
        hideIslandLoading();
    }
}

/*
 * forceRefresh 的新語意：
 * - 有快取：立即用快取，背景更新（不再阻塞畫面）。
 * - 無快取：等待網路抓完才回傳。
 * 真正要清快取並等最新資料，請呼叫 forceClearAndSync()。
 */
async function autoLoadCategoryData(cat, forceRefresh = false) {
    const targetApi = API_URLS[cat];
    if (!targetApi) return alert('該語言 API 尚未設定！');

    const cached = __readCategoryCache(cat);
    const now = Date.now();
    const cacheAge = cached ? now - cached.savedAt : Infinity;
    const lastNetworkAt = __categoryLastNetworkAt.get(cat) || 0;
    // 有快取時背景更新最多每分鐘一次，避免登入後立刻按進入遊戲就重複打五支 API。
    const shouldRefresh = (forceRefresh || cacheAge > CATEGORY_CACHE_TTL_MS) && now - lastNetworkAt > 60 * 1000;

    if (cached) {
        if (__loadedCategory !== cat) {
            __applyCategoryData(cat, cached.data, { forceRoadmapRender: true });
        } else {
            renderLevelMenu();
        }
        if (shouldRefresh) __refreshCategoryInBackground(cat, cached.data);
        return cached.data;
    }

    if (__loadedCategory === cat && (rawShadowData.length || rawBlocksData.length)) {
        if (shouldRefresh) {
            __refreshCategoryInBackground(cat, {
                shadow: rawShadowData,
                blocks: rawBlocksData,
                grammar: globalGrammarData,
                dialogue: rawDialogueData,
                word: rawWordData
            });
        }
        renderLevelMenu();
        return null;
    }

    try {
        const freshData = await __fetchCategoryData(cat, forceRefresh, null);
        __applyCategoryData(cat, freshData, { forceRoadmapRender: true });
        __scheduleCategoryCacheWrite(cat, freshData);
        return freshData;
    } catch (error) {
        console.error(`自動更新 ${cat} 地圖失敗:`, error);
        alert('無法連線至 API！請確認網路。');
        return null;
    }
}
