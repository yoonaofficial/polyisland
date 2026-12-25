#!/usr/bin/env node
/*
 * S01 / S02 回歸測試（不需安裝套件）
 * 用法：node tools/test-s01-s02.mjs
 *
 * 以 Node vm 載入實際遊戲腳本，模擬 1／8／10／13／16 題關卡，
 * 覆蓋標準路線、直接挑戰、熟練重打、複習題不排擠核心題，以及金幣遷移／結算防重入。
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
let passed = 0;

function assert(cond, message) {
  if (cond) {
    passed++;
    return;
  }
  failures.push(message);
  console.error(`[FAIL] ${message}`);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function makeStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(String(k), String(v)); },
    removeItem: (k) => { data.delete(k); },
    clear: () => data.clear()
  };
}

function dummyEl(id) {
  const el = {
    id,
    style: {},
    dataset: {},
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
      toggle(c, on) { if (on === undefined) { if (this._s.has(c)) this._s.delete(c); else this._s.add(c); } else if (on) this._s.add(c); else this._s.delete(c); }
    },
    children: [],
    textContent: '',
    innerText: '',
    innerHTML: '',
    disabled: false,
    value: '',
    isConnected: true,
    appendChild() {},
    querySelector() { return dummyEl('child'); },
    querySelectorAll() { return []; },
    addEventListener() {},
    getContext() { return { clearRect() {}, beginPath() {}, arc() {}, fill() {} }; }
  };
  return el;
}

function createDom() {
  const els = new Map();
  const document = {
    hidden: false,
    body: dummyEl('body'),
    getElementById(id) {
      if (!els.has(id)) els.set(id, dummyEl(id));
      return els.get(id);
    },
    querySelector() { return dummyEl('query'); },
    querySelectorAll() { return []; },
    addEventListener() {},
    createElement(tag) { return dummyEl(tag); }
  };
  return document;
}

function makeFirestore(stateByLesson) {
  const chain = {
    collection() { return chain; },
    doc() { return chain; },
    where() { return chain; },
    limit() { return chain; },
    orderBy() { return chain; },
    async get() {
      return {
        exists: false,
        empty: true,
        docs: [],
        data: () => ({}),
        get: () => undefined
      };
    },
    async set() { return; }
  };
  return {
    collection(name) {
      if (name === 'users') {
        return {
          doc() {
            return {
              collection(sub) {
                if (sub !== 'qstate') return chain;
                return {
                  doc(lessonKey) {
                    return {
                      async get() {
                        const items = stateByLesson[lessonKey] || {};
                        return { exists: Object.keys(items).length > 0, data: () => ({ items }) };
                      },
                      async set() { return; }
                    };
                  }
                };
              },
              async get() { return { exists: true, data: () => ({}) }; },
              async set() { return; }
            };
          },
          where() { return chain; }
        };
      }
      return chain;
    },
    FieldPath: function () {}
  };
}

function loadGameContext(options = {}) {
  const localStorage = makeStorage();
  const document = createDom();
  const stateByLesson = options.stateByLesson || {};
  const db = makeFirestore(stateByLesson);
  const context = {
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Math,
    JSON,
    Promise,
    Map,
    Set,
    Object,
    Array,
    String,
    Number,
    Boolean,
    Error,
    parseInt,
    parseFloat,
    isFinite,
    Infinity,
    undefined,
    performance: { now: () => Date.now() },
    location: { search: '' },
    localStorage,
    document,
    navigator: {},
    firebase: { firestore: { FieldValue: { increment: (n) => n, serverTimestamp: () => Date.now() }, FieldPath: function () {} } },
    db,
    auth: {},
    alert() {},
    confirm() { return true; },
    currentUser: { uid: 'u-test', email: 'student@example.com', metadata: { creationTime: options.creationTime || 'Thu, 24 Dec 2026 00:00:00 GMT' } },
    currentUserData: options.userData || { lessonSummary: {}, displayName: '測試' },
    currentConfig: { category: 'korean', level: '1A', unit_id: '1', lesson: '1', lang: 'zh', mode: 'shadow' },
    questions: [],
    wordQuestions: [],
    currentIndex: 0,
    wordIndex: 0,
    totalChallengeQuestions: 0,
    activeChallengeType: 'practice',
    isSentenceKeywordMode: false,
    isSentenceChallengeMode: false,
    answerInputMode: 'speak',
    blockInputMode: 'click',
    isRecording: false,
    isStartingRecording: false,
    currentAudioInstance: null,
    challengeSessionStartTime: Date.now(),
    isIdlePaused: false,
    passedSubQuestions: new Set(),
    currentChallengeScore: 0,
    pointsPerQuestion: 10,
    ladderSession: { active: false, current: null, phase: 'idle' }
  };
  context.window = context;
  context.globalThis = context;
  context.window.currentUserData = context.currentUserData;
  context.byId = (id) => document.getElementById(id);
  context.setText = (el, value) => { if (el) el.textContent = value == null ? '' : String(value); };
  context.setDisplay = (el, display) => { if (el) el.style.display = display; };
  context.setClass = () => {};
  context.goToStep = () => {};
  context.openModal = () => {};
  context.closeModal = () => {};
  context.bumpRoadmapVersion = () => {};
  context.displayQuestion = () => {};
  context.displayWordQuestion = () => {};
  context.playAudioOrTTS = () => {};
  context.playSfx = () => {};
  context.shuffleArray = (arr) => arr.slice();
  context.getWordTranslation = () => '';
  context.normalizeLevelStr = (v) => String(v || '').trim().toUpperCase();
  context.getItemField = (item, field) => {
    if (!item) return '';
    if (item[field] !== undefined) return String(item[field]);
    return '';
  };
  context.getIndexedItems = (dataset, level, unitId, lesson) => {
    const key = `${dataset}|${unitId}|${lesson}`;
    return (options.indexed && options.indexed[key]) ? options.indexed[key].slice() : [];
  };
  context.finishCurrentChallenge = async () => {
    context.__finished = true;
    context.__stars = typeof context.ladderComputeStars === 'function' ? context.ladderComputeStars() : null;
    context.__firstPassMid = context.ladderSession.firstPassMid;
    context.__firstPassHigh = context.ladderSession.firstPassHigh;
    context.__mastered = (context.ladderSession.items || []).filter(i => !i.isReview && i.mastered).length;
    context.__coreGraded = context.ladderSession.coreGradedPresented;
    context.__reviewSeen = (context.ladderSession.items || []).filter(i => i.isReview && i.touched).length;
    context.__reviewBeforeCoreDone = context.__reviewBeforeCoreDone || false;
  };
  context.consumeHeartForDirectFail = async () => { context.__heartConsumed = (context.__heartConsumed || 0) + 1; };
  context.addCoins = async (n) => { context.__coins = (context.__coins || 0) + n; };
  context.showCoinToast = () => {};
  context.updateCoinDisplay = () => {};
  context.getSkillScore = () => 100;
  context.computeBadgeLevel = () => '1A-1';
  context.computeChallengeAggregates = () => ({ totalChallengeStars: 0, totalChallengeXp: 0, totalChallengeTime: 0 });

  vm.createContext(context);
  vm.runInContext(read('js/core/02-utils.js'), context);
  vm.runInContext(read('js/features/progress-rewards.js'), context);
  vm.runInContext(read('js/features/ladder.js'), context);
  context.ladderShowCardPage = (list, opts) => { if (opts && typeof opts.onDone === 'function') opts.onDone(); };
  context.ladderRenderProgress = () => {};
  context.ladderStartFluency = () => {};
  context.ladderStopFluency = () => {};
  context.ladderApplyStageFlags = () => {};
  return context;
}

function makeQuestions(n, prefix = 'Q') {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + 1}`, text: `문항${i + 1}`, zh_tw: `題${i + 1}` }));
}

async function playAllCorrect(ctx, { n, route, mode = 'shadow', mastered = false, reviews = [], failFirst = false }) {
  var optionsFailFirst = failFirst;
  const lessonKey = `${ctx.currentConfig.category}_${ctx.currentConfig.level}_${ctx.currentConfig.unit_id}_${ctx.currentConfig.lesson}_${mode}`;
  const questions = makeQuestions(n);
  ctx.questions = questions;
  ctx.wordQuestions = questions;
  ctx.__finished = false;
  ctx.__heartConsumed = 0;
  ctx.__reviewBeforeCoreDone = false;
  ctx.__stages = [];
  ctx.__presentedKeys = [];
  ctx.ladderResetSession();
  ctx.ladderSession.active = true;
  ctx.ladderSession.route = route;
  ctx.ladderSession.mode = mode;
  ctx.ladderSession.lesson = ctx.currentConfig.lesson;
  ctx.ladderSession.lessonKey = lessonKey;
  ctx.ladderSession.kind = mode === 'shadow' ? 'S' : (mode === 'blocks' ? 'B' : 'W');

  if (mastered) {
    const stored = {};
    questions.forEach(q => { stored[`${ctx.ladderSession.kind}:${q.id}`] = { lv: 3, ok: 1, w: 0, h: 0, xp: 1, t: Date.now() }; });
    ctx.db.collection = makeFirestore({ [lessonKey]: stored }).collection;
  }

  const origPresent = ctx.ladderPresentItem;
  ctx.ladderPresentItem = function (item) {
    const S = ctx.ladderSession;
    if (item && item.isReview) {
      const coreLeft = (S.items || []).filter(i => !i.isReview && !i.mastered && !i.review).length;
      if (coreLeft > 0) ctx.__reviewBeforeCoreDone = true;
    }
    return origPresent.call(this, item);
  };

  await ctx.ladderBegin();
  let guard = 0;
  const shouldFailFirst = !!optionsFailFirst;
  let failedOnce = false;
  while (ctx.ladderSession.active && ctx.ladderSession.phase === 'ladder' && ctx.ladderSession.current && guard++ < 5000) {
    const stage = ctx.ladderSession.current.stage;
    const key = ctx.ladderSession.current.item && ctx.ladderSession.current.item.key;
    ctx.__stages.push(stage);
    ctx.__presentedKeys.push(key);
    const shouldFail = shouldFailFirst && !failedOnce;
    ctx.ladderSession.current.passed = !shouldFail;
    ctx.ladderSession.current.hintUsed = false;
    if (shouldFail) failedOnce = true;
    ctx.ladderAdvance();
  }
  if (ctx.ladderSession.phase === 'done' && !ctx.__finished) {
    await Promise.resolve();
  }
  let wait = 0;
  while (!ctx.__finished && wait++ < 50) await new Promise(r => setTimeout(r, 10));
  return {
    stars: ctx.__stars,
    firstPassMid: ctx.__firstPassMid,
    firstPassHigh: ctx.__firstPassHigh,
    mastered: ctx.__mastered,
    coreGraded: ctx.__coreGraded,
    reviewSeen: ctx.__reviewSeen,
    reviewBeforeCoreDone: ctx.__reviewBeforeCoreDone,
    heartConsumed: ctx.__heartConsumed || 0,
    finished: ctx.__finished,
    stages: ctx.__stages || [],
    presentedKeys: ctx.__presentedKeys || [],
    guard
  };
}

async function runLadderTests() {
  const sizes = [1, 8, 10, 13, 16];
  for (const n of sizes) {
    for (const route of ['standard', 'direct']) {
      const ctx = loadGameContext();
      const result = await playAllCorrect(ctx, { n, route });
      const label = `${n} 題／${route === 'direct' ? '直接挑戰' : '標準路線'}／全對`;
      assert(result.finished, `${label}：應完成結算`);
      if (route === 'standard') {
        const expectMastered = Math.min(n, 12);
        assert(result.stars === 3, `${label}：本場全對應得 3 星，實際 ${result.stars}（mid=${result.firstPassMid}, high=${result.firstPassHigh}, mastered=${result.mastered}, graded=${result.coreGraded}）`);
        assert(result.mastered === expectMastered, `${label}：本場抽出題應全部熟練，實際 ${result.mastered}`);
        assert(result.stages.every(stage => stage === 2), `${label}：標準路線關卡只能出第 2 階，實際 ${result.stages.join(',')}`);
        assert(result.firstPassHigh === 0, `${label}：標準路線不應再出第 3 階`);
        assert(result.coreGraded === expectMastered, `${label}：標準路線全對時每題只應考一次，實際 ${result.coreGraded}`);
      } else {
        assert(result.stars === 3, `${label}：應得 3 星，實際 ${result.stars}（mid=${result.firstPassMid}, high=${result.firstPassHigh}, mastered=${result.mastered}, graded=${result.coreGraded}）`);
        assert(result.mastered === Math.min(n, 8), `${label}：核心題應全部熟練，實際 ${result.mastered}`);
      }
      if (route === 'direct') {
        const drawn = Math.min(n, 8);
        assert(result.firstPassHigh === drawn, `${label}：直接挑戰第 3 階首次答對應為 ${drawn}，實際 ${result.firstPassHigh}`);
        assert(result.firstPassMid === 0, `${label}：直接挑戰不應再出第 2 階`);
        assert(result.coreGraded === drawn, `${label}：直接挑戰每題只應考一次，實際 ${result.coreGraded}`);
        assert(result.stages.every(stage => stage === 3), `${label}：直接挑戰只能出第 3 階，實際 ${result.stages.join(',')}`);
        assert(result.heartConsumed === 0, `${label}：全對不應扣愛心`);
      }
    }
  }

  for (const n of sizes) {
    const ctx = loadGameContext();
    const result = await playAllCorrect(ctx, { n, route: 'direct', mastered: true });
    const label = `${n} 題／直接挑戰／熟練重打全對`;
    assert(result.finished, `${label}：應完成結算`);
    assert(result.stars === 3, `${label}：應得 3 星，實際 ${result.stars}（mid=${result.firstPassMid}, high=${result.firstPassHigh}）`);
    assert(result.firstPassHigh === Math.min(n, 8) && result.firstPassMid === 0, `${label}：重打仍只考第 3 階`);
    assert(result.stages.every(stage => stage === 3), `${label}：熟練重打也只能出第 3 階`);
    assert(result.heartConsumed === 0, `${label}：全對不應扣愛心`);
  }

  {
    const ctx = loadGameContext();
    const result = await playAllCorrect(ctx, { n: 8, route: 'direct', failFirst: true });
    const firstKey = result.presentedKeys[0];
    const repeats = result.presentedKeys.filter(k => k === firstKey).length;
    assert(result.finished, '直接挑戰答錯後仍應結算');
    assert(repeats === 1, `直接挑戰答錯的題不可再出現，實際出現 ${repeats} 次`);
    assert(result.firstPassHigh === 7, `8 題錯 1 題時第 3 階首次答對應為 7，實際 ${result.firstPassHigh}`);
    assert(result.stars === 2, `8 題錯 1 題（7/8＝87.5%）應得 2 星，實際 ${result.stars}`);
  }

  {
    const ctx = loadGameContext({
      userData: {
        displayName: '測試',
        lessonSummary: {
          korean_1A_1_2_shadow: { n: 4, m: 1, t: Date.now() }
        }
      },
      indexed: {
        'shadow|1|2': makeQuestions(4, 'R')
      },
      stateByLesson: {
        korean_1A_1_2_shadow: {
          'S:R1': { lv: 2, ok: 0, w: 1, t: Date.now() },
          'S:R2': { lv: 2, ok: 0, w: 1, t: Date.now() }
        }
      }
    });
    const result = await playAllCorrect(ctx, { n: 10, route: 'standard' });
    assert(result.stars === 3, `10 題標準路線含複習題：應得 3 星，實際 ${result.stars}`);
    assert(result.mastered === 10, `10 題標準路線含複習題：核心題應全部熟練，實際 ${result.mastered}`);
    assert(!result.reviewBeforeCoreDone, '複習題不可在核心題完成前出題');
  }

  {
    const ctx = loadGameContext();
    assert(ctx.ladderCoreGradedCap(1, 'standard') === 2, '標準路線 1 題上限應為 1＋1 次重出＝2');
    assert(ctx.ladderCoreGradedCap(8, 'standard', 'shadow') === 12, '句子跟讀標準路線 8 題上限應受 12 題封頂');
    assert(ctx.ladderCoreGradedCap(16, 'standard', 'shadow') === 12, '句子跟讀標準路線 16 題上限應為 12');
    assert(ctx.ladderCoreGradedCap(16, 'standard', 'word_choice') === 14, '單字選擇標準路線上限應為 14');
    assert(ctx.ladderCoreGradedCap(16, 'standard', 'blocks') === 14, '字塊重組標準路線上限應為 14');
    assert(ctx.ladderCoreGradedCap(16, 'standard', 'word_shadow') === 12, '單字跟讀標準路線上限應為 12');
    assert(ctx.ladderCoreGradedCap(16, 'standard', 'sentence_chat') === 10, '對話挑戰標準路線上限應為 10');
    assert(ctx.ladderCoreGradedCap(16, 'standard', 'unknown_mode') === 12, '未知題型標準路線上限應回退為 12');
    assert(ctx.ladderCoreGradedCap(1, 'direct') === 1, '直接挑戰 1 題上限應為 1');
    assert(ctx.ladderCoreGradedCap(16, 'direct', 'shadow') === 8, '句子跟讀直接挑戰 16 題上限應為 8');
    assert(ctx.ladderCoreGradedCap(16, 'direct', 'word_choice') === 10, '單字選擇直接挑戰上限應為 10');
    assert(ctx.ladderCoreGradedCap(16, 'direct', 'blocks') === 10, '字塊重組直接挑戰上限應為 10');
    assert(ctx.ladderCoreGradedCap(16, 'direct', 'word_shadow') === 8, '單字跟讀直接挑戰上限應為 8');
    assert(ctx.ladderCoreGradedCap(16, 'direct', 'sentence_chat') === 6, '對話挑戰直接挑戰上限應為 6');
    assert(ctx.ladderCoreGradedCap(16, 'direct', 'unknown_mode') === 8, '未知題型直接挑戰上限應回退為 8');
    assert(ctx.ladderStartingLevel({ lv: 1, ok: 0 }, 'direct', 'shadow') === 3, '直接挑戰起始階應固定為 3');
    assert(ctx.ladderStartingLevel({ lv: 3, ok: 1 }, 'direct', 'shadow') === 3, '直接挑戰熟練重打仍從第 3 階開始');
    assert(ctx.ladderStartingLevel({ lv: 3, ok: 1 }, 'standard', 'shadow') === 2, '標準路線關卡固定從第 2 階開始');
  }
}

async function runDirectXpTests() {
  const ctx = loadGameContext();
  const beforePerfect10 = ctx.calcUnifiedChallengeXp(10, 10, 10, 0, 0, 3);
  assert(beforePerfect10 === 430, `改版前 10 題完美直接挑戰應為 430 XP，實際 ${beforePerfect10}`);

  const perfect = await playAllCorrect(loadGameContext(), { n: 10, route: 'direct' });
  const perfectXp = ctx.calcDirectChallengeXp(perfect.firstPassHigh, perfect.firstPassHigh, 0, perfect.stars);
  assert(perfect.stars === 3 && perfect.firstPassHigh === 8, '10 題句子跟讀直接挑戰應抽出 8 題且全對 3 星');
  assert(perfectXp === 344, `抽出 8 題完美直接挑戰 XP 應為 344，實際 ${perfectXp}`);
  assert(perfectXp < beforePerfect10, '抽出題數變少後，單場 XP 不可高過舊的整關完美分數');
  assert(ctx.grantDirectChallengeXp(perfectXp, 0) === 344, '首次完美通關應實發本場 XP');

  const partialCtx = loadGameContext();
  const partial = await playAllCorrect(partialCtx, { n: 10, route: 'direct', failFirst: true });
  const partialXp = ctx.calcDirectChallengeXp(8, partial.firstPassHigh, 1, partial.stars);
  assert(partial.firstPassHigh === 7 && partial.stars === 2, `抽出 8 題錯 1 題應為 7/8 與 2 星，實際 high=${partial.firstPassHigh} stars=${partial.stars}`);
  assert(partialXp === 210, `抽出 8 題錯 1 題過渡 XP 應為 7×30＝210，實際 ${partialXp}`);
  assert(partialXp > 0, '部分答對的直接挑戰 XP 不可為 0');

  const replay = await playAllCorrect(loadGameContext(), { n: 10, route: 'direct', mastered: true });
  const replayXp = ctx.calcDirectChallengeXp(replay.firstPassHigh, replay.firstPassHigh, 0, replay.stars);
  assert(replay.stars === 3 && replayXp === 344, `熟練重打完美場次應按抽出題數算出 344 XP，實際 ${replayXp}`);
  assert(ctx.grantDirectChallengeXp(replayXp, 344) === 0, '熟練重打若已拿過本場最佳，補差額應為 0');
  assert(ctx.grantDirectChallengeXp(replayXp, 430) === 0, '若先前最佳是舊的整關 430，較小抽出場次不可再補差額');
  assert(ctx.grantDirectChallengeXp(replayXp, 300) === 44, '若先前最佳只有 300，重打完美應補 44');
}

function runEconomyTests() {
  const ctx = loadGameContext({
    userData: { coins: 200 },
    creationTime: 'Thu, 24 Dec 2026 00:00:00 GMT'
  });
  const postV2 = Date.parse('Thu, 24 Dec 2026 00:00:00 GMT');
  const preV2 = Date.parse('2026-12-19T00:00:00+08:00');

  const fresh = ctx.computeCoinEconomyMigration({ coins: 200 }, postV2);
  assert(fresh.multiplied === false && fresh.coins === 200, `改版後新帳號不可把 200 金乘成 ${fresh.coins}`);

  const missingCoins = ctx.computeCoinEconomyMigration({}, postV2);
  assert(missingCoins.coins === 100 && missingCoins.multiplied === false, '改版後缺 coins 的新帳號應補 100，且不可乘 10');

  const legacy = ctx.computeCoinEconomyMigration({ coins: 35 }, preV2);
  assert(legacy.multiplied === true && legacy.coins === 350, `改版前舊帳號 35 金應遷移成 350，實際 ${legacy.coins}`);

  const already = ctx.computeCoinEconomyMigration({ coins: 2000, coinEconomyV2: 1 }, postV2);
  assert(already.changed === false && already.coins === 2000, '已標記 coinEconomyV2 的帳號不可再遷移');

  const unknown = ctx.computeCoinEconomyMigration({ coins: 200 }, null);
  assert(unknown.multiplied === false && unknown.coins === 200, '無法判斷建立日時不可乘 10，避免誤傷新帳號');

  const signup = ctx.buildNewAccountEconomyFields();
  assert(signup.coins === 100 && signup.coinEconomyV2 === 1 && signup.skillV2 === 1, '新帳號初始資料須含 coins／coinEconomyV2／skillV2');
  assert(signup.hearts === 3, '新帳號登入愛心應為 3');
  assert(/const HEART_MAX = 3/.test(read('js/features/progress-rewards.js')) && /const HEART_LOGIN = 3/.test(read('js/features/progress-rewards.js')), '愛心上限與登入數量都應為 3');
  ctx.window.currentUserData = { displayName: '測試' };
  ctx.currentUserData = ctx.window.currentUserData;
  assert(ctx.getHearts() === 3, `缺 hearts 欄位時登入應給 3 顆，實際 ${ctx.getHearts()}`);
  ctx.window.currentUserData.hearts = 5;
  assert(ctx.getHearts() === 3, '舊帳號超過上限的愛心應被上限 3 夾住');

  assert(ctx.beginExclusiveSettlement('challenge', 'run-1') === true, '第一次結算應取得鎖');
  assert(ctx.beginExclusiveSettlement('challenge', 'run-1') === false, '同一 runId 不可重複結算');
  ctx.resetExclusiveSettlements();
  assert(ctx.beginExclusiveSettlement('challenge', 'run-1') === true, '新開一場後應可再結算');

  const rewards = read('js/features/progress-rewards.js');
  const auth = read('js/services/auth-account.js');
  const html = read('index.html');
  const ladder = read('js/features/ladder.js');
  const flow = read('js/app/challenge-flow.js');
  assert(!/addCoins\(50\)/.test(rewards), '送愛心不可再發 50 金幣');
  assert(!/\+50 金幣/.test(rewards), '送愛心提示不可再寫 +50 金幣');
  assert(/coinEconomyV2/.test(auth) && /buildNewAccountEconomyFields/.test(auth), '註冊流程須寫入遷移旗標');
  assert(!/buyShieldWithCoins/.test(html) && !/星徽/.test(html) && !/容錯護盾/.test(html), '商店不可再顯示護盾或星徽');
  assert(!/awardStarBadge\(/.test(ladder), '直接挑戰 3 星不可再發星徽');
  assert(/beginExclusiveSettlement\('challenge'/.test(flow), '完成結算須防重入');
  assert(/beginExclusiveSettlement\('grammar'/.test(flow), '語法任務結算須防重入');
  assert(/requireLoggedInForHearts/.test(rewards) && /function openHeartHelpModal/.test(rewards), '愛心視窗須先檢查登入');
  assert(/sendHeartToFriend/.test(html) === false, '送愛心按鈕由腳本動態產生');
  assert(/heart-incoming-gifts/.test(html) && /heart-incoming-requests/.test(html), '愛心視窗須有待領禮物與求助列表');
  assert(/HEART_SEND_DAILY_MAX = 5/.test(rewards) && /HEART_RECEIVE_DAILY_MAX = 3/.test(rewards), '送心／領心每日上限須為 5／3');
  assert(/pending_claim/.test(rewards) && /claimHeartGift/.test(rewards), '收到的愛心須由對方確認領取');
  assert(/runTransaction/.test(rewards), '領取愛心須用交易避免重複入帳');
  assert(/calcDirectChallengeXp/.test(flow) && /grantDirectChallengeXp/.test(flow), '直接挑戰結算須走過渡 XP 與補差額');
  assert(/向好友求助/.test(html) && /送愛心給好友/.test(html) && /待領取的愛心/.test(html) && /好友的求助/.test(html), '愛心視窗須拆成待領取／求助／送出區塊');
  assert(/愛心不足？向好友求助/.test(html), '愛心為 0 時視窗須有求助提示');
  assert(!/heart-short-badge/.test(html) && !/>求助</.test(html), '上方愛心旁不可再顯示求助小標');
  assert(/lbl-heart-icon/.test(html), '上方愛心圖示須可在 0 顆時改成灰色');
  assert(!/請先登入才能使用愛心/.test(rewards), '未登入時不可跳出愛心登入提示');
  assert(/openHeartHelpModal\('ask'\)/.test(html) && /openHeartHelpModal\('ask'\)/.test(ladder), '愛心為 0 時應直接打開求助區塊');
}

async function runHeartAskGuardTests() {
  const writes = [];
  const ctx = loadGameContext({
    userData: {
      displayName: '測試',
      hearts: 3,
      heartUpdatedAt: Date.now(),
      friends: ['friend.one@example.com']
    }
  });
  ctx.currentUser = { uid: 'u-test', email: 'student@example.com' };
  ctx.window.currentUserData = ctx.currentUserData = {
    displayName: '測試',
    hearts: 3,
    heartUpdatedAt: Date.now(),
    friends: ['friend.one@example.com']
  };
  const originalCollection = ctx.db.collection.bind(ctx.db);
  ctx.db.collection = (name) => {
    const col = originalCollection(name);
    if (name !== 'heartRequests' && name !== 'users') return col;
    return {
      ...col,
      doc(id) {
        const ref = col.doc ? col.doc(id) : { async get() { return { exists: false, data: () => ({}) }; }, async set() {} };
        return {
          async get() { return ref.get ? ref.get() : { exists: false, data: () => ({}) }; },
          async set(data) { writes.push({ name, id, data }); }
        };
      },
      where() {
        return {
          limit() {
            return {
              async get() {
                return { empty: false, docs: [{ id: 'friend-uid', data: () => ({ email: 'friend.one@example.com' }) }] };
              }
            };
          },
          async get() {
            return { empty: false, docs: [{ id: 'friend-uid', data: () => ({ email: 'friend.one@example.com' }) }] };
          }
        };
      }
    };
  };
  ctx.showCoinToast = (msg) => { ctx.__toast = msg; };

  assert(ctx.canAskFriendsForHeart() === false, '愛心 3/3 時不可求助');
  ctx.window.currentUserData.hearts = 2;
  ctx.currentUserData.hearts = 2;
  assert(ctx.canAskFriendsForHeart() === false, '愛心還有 2 顆時不可求助');
  ctx.renderHeartFriendSections();
  assert(!/向這位好友求助/.test(ctx.byId('heart-ask-list').innerHTML || ''), '愛心不是 0 時求助列表不應出現求助按鈕');
  assert(/送愛心/.test(ctx.byId('heart-send-list').innerHTML || ''), '愛心不是 0 時仍應可送愛心');
  await ctx.requestHeartFromFriend('friend.one@example.com');
  assert(writes.length === 0, '愛心不是 0 時 requestHeartFromFriend 不可寫入 Firestore');
  assert(/愛心用完時才能向好友求助/.test(ctx.__toast || ''), `非 0 愛心求助應提示，實際 ${ctx.__toast}`);

  ctx.window.currentUserData.hearts = 0;
  ctx.currentUserData.hearts = 0;
  ctx.currentUserData.heartUpdatedAt = Date.now();
  assert(ctx.canAskFriendsForHeart() === true, '愛心為 0 時應可求助');
  ctx.renderHeartFriendSections();
  assert(/向這位好友求助/.test(ctx.byId('heart-ask-list').innerHTML || ''), '愛心為 0 時應顯示求助按鈕');
  await ctx.requestHeartFromFriend('friend.one@example.com');
  assert(writes.some(w => w.name === 'heartRequests'), '愛心為 0 時求助應寫入 heartRequests');

  ctx.__toast = '';
  ctx.currentUser = null;
  ctx.window.currentUserData = null;
  ctx.currentUserData = null;
  await ctx.openHeartHelpModal();
  await ctx.requestHeartFromFriend('friend.one@example.com');
  assert(!ctx.__toast, `未登入時愛心操作應安靜略過，實際提示 ${ctx.__toast}`);
}

async function main() {
  await runLadderTests();
  await runDirectXpTests();
  runEconomyTests();
  await runHeartAskGuardTests();
  if (failures.length) {
    console.error(`\nFAILED: ${failures.length} 項失敗，${passed} 項通過`);
    process.exit(1);
  }
  console.log(`PASSED: ${passed} 項檢查全部通過`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
