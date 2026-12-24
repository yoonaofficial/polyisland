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

async function playAllCorrect(ctx, { n, route, mode = 'shadow', mastered = false, reviews = [] }) {
  const lessonKey = `${ctx.currentConfig.category}_${ctx.currentConfig.level}_${ctx.currentConfig.unit_id}_${ctx.currentConfig.lesson}_${mode}`;
  const questions = makeQuestions(n);
  ctx.questions = questions;
  ctx.wordQuestions = questions;
  ctx.__finished = false;
  ctx.__heartConsumed = 0;
  ctx.__reviewBeforeCoreDone = false;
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
  while (ctx.ladderSession.active && ctx.ladderSession.phase === 'ladder' && ctx.ladderSession.current && guard++ < 5000) {
    ctx.ladderSession.current.passed = true;
    ctx.ladderSession.current.hintUsed = false;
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
      assert(result.stars === 3, `${label}：應得 3 星，實際 ${result.stars}（mid=${result.firstPassMid}, high=${result.firstPassHigh}, mastered=${result.mastered}, graded=${result.coreGraded}）`);
      assert(result.mastered === n, `${label}：核心題應全部熟練，實際 ${result.mastered}`);
      if (route === 'direct') {
        assert(result.firstPassMid === n && result.firstPassHigh === n, `${label}：直接挑戰首次中／高應皆為 ${n}`);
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
    assert(result.firstPassMid === n && result.firstPassHigh === n, `${label}：重打仍須從同一起始階計算首次答對`);
    assert(result.heartConsumed === 0, `${label}：全對不應扣愛心`);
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
    assert(ctx.ladderCoreGradedCap(1) === 4, '1 題上限應為 1×2＋1×2＝4');
    assert(ctx.ladderCoreGradedCap(16) === 64, '16 題上限應為 16×2＋16×2＝64');
    assert(ctx.ladderStartingLevel({ lv: 3, ok: 1 }, 'direct', 'shadow') === 2, '直接挑戰起始階應固定為 2');
    assert(ctx.ladderStartingLevel({ lv: 3, ok: 1 }, 'standard', 'shadow') === 3, '標準路線仍可沿用熟練進度');
  }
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
}

async function main() {
  await runLadderTests();
  runEconomyTests();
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
