#!/usr/bin/env node
/*
 * 關卡錄音／播放／標準路線回歸測試（不需安裝套件）
 * 用法：node tools/test-level-voice-standard.mjs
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

function dummyEl(id) {
  return {
    id,
    style: {},
    dataset: {},
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
      toggle(c, on) {
        if (on === undefined) {
          if (this._s.has(c)) this._s.delete(c);
          else this._s.add(c);
        } else if (on) this._s.add(c);
        else this._s.delete(c);
      }
    },
    textContent: '',
    innerText: '',
    innerHTML: '',
    disabled: false,
    value: '',
    isConnected: true,
    appendChild() {},
    replaceChildren() {},
    querySelector() { return dummyEl('child'); },
    querySelectorAll() { return []; },
    addEventListener() {},
    getContext() { return { clearRect() {}, beginPath() {}, arc() {}, fill() {} }; }
  };
}

function makeTestStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => { data.set(String(k), String(v)); },
    removeItem: (k) => { data.delete(k); }
  };
}

function loadLadderContext(storedItems = null, storage = null) {
  const document = {
    hidden: false,
    body: dummyEl('body'),
    getElementById(id) { return dummyEl(id); },
    querySelector() { return dummyEl('query'); },
    querySelectorAll() { return []; },
    addEventListener() {},
    createElement(tag) { return dummyEl(tag); }
  };
  const context = {
    console,
    setTimeout,
    clearTimeout,
    Date,
    Math,
    JSON,
    Promise,
    location: { search: '' },
    performance: { now: () => Date.now() },
    document,
    localStorage: storage || makeTestStorage(),
    currentUser: { uid: 'u-test' },
    currentUserData: { displayName: '測試', lessonSummary: {} },
    currentConfig: { category: 'korean', level: '1A', unit_id: '1', lesson: '1', mode: 'shadow' },
    questions: [],
    wordQuestions: [],
    currentIndex: 0,
    wordIndex: 0,
    totalChallengeQuestions: 0,
    activeChallengeType: 'practice',
    isCurrentQuestionAnswered: false,
    ladderSession: { active: false, current: null, phase: 'idle' }
  };
  context.window = context;
  context.globalThis = context;
  context.window.currentUserData = context.currentUserData;
  context.byId = (id) => document.getElementById(id);
  context.setText = (el, value) => { if (el) el.textContent = value == null ? '' : String(value); };
  context.goToStep = () => {};
  context.displayQuestion = () => {};
  context.displayWordQuestion = () => {};
  context.playAudioOrTTS = () => {};
  context.playSfx = () => {};
  context.shuffleArray = (arr) => arr.slice();
  context.getWordTranslation = () => '';
  context.normalizeLevelStr = (v) => String(v || '').trim().toUpperCase();
  context.getItemField = (item, field) => (item && item[field] !== undefined) ? String(item[field]) : '';
  context.getIndexedItems = () => [];
  context.finishCurrentChallenge = async () => { context.__finished = true; };
  context.consumeHeartForDirectFail = async () => {};
  context.showCoinToast = () => {};
  context.bumpRoadmapVersion = () => {};
  context.db = {
    collection() {
      return {
        doc() {
          return {
            collection() {
              return {
                doc() {
                  return {
                    async get() {
                      if (!storedItems) return { exists: false, data: () => ({}) };
                      return { exists: true, data: () => ({ items: storedItems }) };
                    },
                    async set() { return; }
                  };
                }
              };
            }
          };
        }
      };
    }
  };
  vm.createContext(context);
  vm.runInContext(read('js/core/02-utils.js'), context);
  vm.runInContext(read('js/features/progress-rewards.js'), context);
  vm.runInContext(read('js/features/ladder.js'), context);
  context.__warmups = [];
  context.ladderShowCardPage = (list, opts) => {
    context.__warmups.push({
      mode: opts && opts.mode,
      count: (list || []).length,
      skippable: !!(opts && opts.mode === 'warmup'),
      texts: (list || []).map(it => (it && it.ref && (it.ref.text || it.ref.fullText)) || '')
    });
    if (opts && typeof opts.onDone === 'function') opts.onDone();
  };
  context.ladderRenderProgress = () => {};
  context.ladderStartFluency = () => {};
  context.ladderStopFluency = () => {};
  context.ladderApplyStageFlags = () => {};
  return context;
}

function makeQuestions(n) {
  return Array.from({ length: n }, (_, i) => ({ id: `Q${i + 1}`, text: `문항${i + 1}`, zh_tw: `題${i + 1}` }));
}

async function beginStandard(n, route = 'standard', storedItems = null, storage = null) {
  const ctx = loadLadderContext(storedItems, storage);
  const questions = makeQuestions(n);
  ctx.questions = questions;
  ctx.wordQuestions = questions;
  ctx.ladderResetSession();
  ctx.ladderSession.active = true;
  ctx.ladderSession.route = route;
  ctx.ladderSession.mode = 'shadow';
  ctx.ladderSession.lesson = '1';
  ctx.ladderSession.lessonKey = 'korean_1A_1_1_shadow';
  ctx.ladderSession.kind = 'S';
  await ctx.ladderBegin();
  return ctx;
}

function testMarkup() {
  const html = read('index.html');
  const audio = read('js/services/audio.js');
  const speech = read('js/services/speech-recognition.js');
  const layout = read('js/features/answer-layout.js');

  assert(/id="btn-start-record"[^>]*onclick="toggleRecording\(\)"/.test(html), '句子跟讀應保留錄音鍵');
  assert(/id="btn-word-shadow-start-record"[^>]*onclick="toggleRecording\(\)"/.test(html), '單字跟讀應保留錄音鍵');
  assert(/id="btn-chat-start-record"[^>]*onclick="toggleRecording\(\)"/.test(html), '對話挑戰應保留錄音鍵');
  assert((html.match(/btn-answer-mode-toggle act-toggle/g) || []).length === 3, '句子／單字／對話左下應恢復錄音／鍵盤切換鍵');
  assert(/onclick="toggleAnswerMode\(\)"/.test(html), '切換鍵應呼叫 toggleAnswerMode');
  assert(!/act-toggle-spacer/.test(html), '不可再留下沒有實際按鍵的切換鍵佔位');
  assert(/function toggleAnswerMode\(/.test(layout), 'answer-layout 應保留語音／打字切換');
  assert(/preferred_answer_mode/.test(layout), '切換後應記住作答方式');
  assert(/showMicUserMessage/.test(speech), '錄音失敗時應顯示可見提示');
  assert(/此瀏覽器不支援語音辨識/.test(speech), '不支援語音辨識時應有明確說明');
  assert(/麥克風權限未開啟/.test(speech), '麥克風權限被拒時應有明確說明');
  assert(/pendingPlayback/.test(audio) && /not-allowed/.test(audio), '自動播放被擋時應在下次手勢重試');
  assert(/點我聽/.test(audio) && /btn-tap-to-listen/.test(audio) && /playPendingAudioFromTap/.test(audio), '自動播放被擋時應顯示「點我聽」');
  assert(/noteQuestionAudioChanged/.test(audio) && /hideTapToListenButton/.test(audio), '換題或結束關卡時應能收起「點我聽」');
  assert(/releaseAudioPlaybackLock/.test(audio), '播放失敗後應解除錄音鎖，避免錄音鍵沒反應');
  assert(/ko-KR/.test(audio) && /ja-JP/.test(audio) && /en-US/.test(audio), 'TTS 應使用正確語言代碼');
}

async function testStandardRoute() {
  const ctx = await beginStandard(8, 'standard');
  assert(ctx.__warmups.length === 1, '標準路線應先出現熱身');
  assert(ctx.__warmups[0].mode === 'warmup', '標準路線熱身模式應為 warmup');
  assert(ctx.__warmups[0].count === 8, `標準路線熱身應顯示完整 8 張第 1 階字卡，實際 ${ctx.__warmups[0].count}`);
  assert(ctx.ladderSession.current && ctx.ladderSession.current.stage === 2, '熱身結束後關卡應從第 2 階出題');

  const stages = [];
  let guard = 0;
  while (ctx.ladderSession.active && ctx.ladderSession.phase === 'ladder' && ctx.ladderSession.current && guard++ < 50) {
    stages.push(ctx.ladderSession.current.stage);
    ctx.ladderSession.current.passed = true;
    ctx.ladderSession.current.hintUsed = false;
    ctx.ladderAdvance();
  }
  assert(stages.length === 8 && stages.every(s => s === 2), `標準路線全對應只考 8 題第 2 階，實際 ${stages.join(',')}`);
  assert(ctx.ladderSession.practiceFirstMid === 8, `標準路線全對時第 2 階首次無提示應為 8，實際 ${ctx.ladderSession.practiceFirstMid}`);
  assert(ctx.ladderSession.practiceFirstHigh === 0, '標準路線不應累計第 3 階首次答對');
  assert(ctx.ladderComputeStars() === 3, '標準路線全對應得 3 星');

  const direct = await beginStandard(8, 'direct');
  assert(direct.__warmups.length === 0, '直接挑戰不可出現熱身');
  assert(direct.ladderSession.current && direct.ladderSession.current.stage === 3, '直接挑戰應維持第 3 階');

  const miss = await beginStandard(4, 'standard');
  const firstKey = miss.ladderSession.current.item.key;
  miss.ladderSession.current.passed = false;
  miss.ladderSession.current.hintUsed = false;
  miss.ladderAdvance();
  let sawRetry = false;
  let firstKeyCount = 1;
  guard = 0;
  while (miss.ladderSession.active && miss.ladderSession.phase === 'ladder' && miss.ladderSession.current && guard++ < 40) {
    if (miss.ladderSession.current.item.key === firstKey) {
      firstKeyCount++;
      sawRetry = true;
      miss.ladderSession.current.passed = false;
    } else {
      miss.ladderSession.current.passed = true;
    }
    miss.ladderSession.current.hintUsed = false;
    miss.ladderAdvance();
  }
  assert(sawRetry, '標準路線第一次答錯後應重出該題');
  assert(firstKeyCount === 2, `標準路線同一題最多作答 2 次，實際 ${firstKeyCount}`);

  const hint = await beginStandard(3, 'standard');
  hint.ladderSession.current.passed = true;
  hint.ladderSession.current.hintUsed = true;
  const hintKey = hint.ladderSession.current.item.key;
  hint.ladderAdvance();
  assert(hint.ladderSession.items.find(i => i.key === hintKey).mastered === false, '使用提示答對不可算熟練');

  const starCtx = loadLadderContext();
  starCtx.ladderSession.totalItems = 10;
  starCtx.ladderSession.route = 'standard';
  starCtx.ladderSession.items = Array.from({ length: 10 }, (_, i) => ({ mastered: i < 8, isReview: false }));
  assert(starCtx.ladderComputeStars() === 2, `標準路線 80% 熟練應得 2 星，實際 ${starCtx.ladderComputeStars()}`);
  starCtx.ladderSession.items.forEach((item, i) => { item.mastered = i < 6; });
  assert(starCtx.ladderComputeStars() === 1, `標準路線 60% 熟練應得 1 星，實際 ${starCtx.ladderComputeStars()}`);

  const xpCtx = loadLadderContext();
  const perfect = xpCtx.calcUnifiedPracticeXp(10, 10, 0, 0, 0);
  assert(perfect.raw === 90, `標準路線 10 題全對 XP 應為 90，實際 ${perfect.raw}`);
  const partial = xpCtx.calcUnifiedPracticeXp(10, 7, 0, 2, 0);
  assert(partial.raw === 65, `標準路線不可把第 2 階重複加到第 3 階，實際 ${partial.raw}`);

  const capCtx = loadLadderContext();
  const ladderSrc = read('js/features/ladder.js');
  assert(/const LADDER_RETRY_GAP = 2;/.test(ladderSrc) && /const LADDER_RETRY_GAP_MAX = 4;/.test(ladderSrc), '標準路線冷卻應為 2～4 題');
  const seenCooldown = new Set();
  for (let i = 0; i < 40; i++) seenCooldown.add(capCtx.ladderRetryCooldown());
  assert([...seenCooldown].every(v => v >= 2 && v <= 4), `冷卻值應落在 2～4，實際 ${[...seenCooldown].join(',')}`);
  assert(capCtx.ladderCoreGradedCap(8, 'standard', 'shadow') === 12, '句子跟讀少於上限時仍受重出額度與 12 題上限約束');
  assert(capCtx.ladderCoreGradedCap(4, 'standard', 'shadow') === 8, '句子跟讀 4 題上限應為 4＋4 次重出＝8');
  assert(capCtx.ladderCoreGradedCap(20, 'standard', 'word_shadow') === 12, '單字跟讀上限應為 12');
  assert(capCtx.ladderCoreGradedCap(20, 'standard', 'word_choice') === 14, '單字選擇上限應為 14');
  assert(capCtx.ladderCoreGradedCap(20, 'standard', 'blocks') === 14, '字塊重組上限應為 14');
  assert(capCtx.ladderCoreGradedCap(20, 'standard', 'sentence_chat') === 10, '對話挑戰上限應為 10');
  assert(capCtx.ladderCoreGradedCap(20, 'standard', 'mystery') === 12, '未知題型上限應回退為 12');
  assert(capCtx.ladderCoreGradedCap(16, 'direct', 'shadow') === 8, '句子跟讀直接挑戰上限應為 8，且不受標準路線 12 題上限影響');

  const under = await beginStandard(4, 'standard');
  let underCount = 0;
  let guardUnder = 0;
  while (under.ladderSession.active && under.ladderSession.phase === 'ladder' && under.ladderSession.current && guardUnder++ < 20) {
    underCount++;
    under.ladderSession.current.passed = true;
    under.ladderSession.current.hintUsed = false;
    under.ladderAdvance();
  }
  assert(underCount === 4, `題數少於上限時應在全部做完後提早結算，實際出題 ${underCount}`);

  const over = await beginStandard(16, 'standard');
  let overCount = 0;
  let guardOver = 0;
  while (over.ladderSession.active && over.ladderSession.phase === 'ladder' && over.ladderSession.current && guardOver++ < 40) {
    overCount++;
    over.ladderSession.current.passed = true;
    over.ladderSession.current.hintUsed = false;
    over.ladderAdvance();
  }
  assert(overCount === 11, `句子跟讀題數多於上限時應保留 1 次重出空位，實際出題 ${overCount}`);
  assert(over.ladderSession.practiceFirstMid === 11, `超過上限時只應累計實際考過的首次答對，實際 ${over.ladderSession.practiceFirstMid}`);
  assert(over.ladderSession.totalItems === 11, `超過上限時熟練分母應為本場實際出過的題數，實際 ${over.ladderSession.totalItems}`);
  assert(over.ladderComputeStars() === 3, `16 題句子跟讀標準路線全對應得 3 星，實際 ${over.ladderComputeStars()}`);
  const overXp = over.calcUnifiedPracticeXp(over.ladderSession.totalItems, over.ladderSession.practiceFirstMid, 0, 0, 0);
  assert(overXp.raw === 99, `16 題標準路線全對 XP 應按實際出過的 11 題計算為 99，實際 ${overXp.raw}`);

  const nearCap = await beginStandard(12, 'standard');
  const missKey = nearCap.ladderSession.current.item.key;
  nearCap.ladderSession.current.passed = false;
  nearCap.ladderSession.current.hintUsed = false;
  nearCap.ladderAdvance();
  let presented = 1;
  let reasked = false;
  let guardNear = 0;
  while (nearCap.ladderSession.active && nearCap.ladderSession.phase === 'ladder' && nearCap.ladderSession.current && guardNear++ < 30) {
    presented++;
    if (nearCap.ladderSession.current.item.key === missKey) reasked = true;
    nearCap.ladderSession.current.passed = true;
    nearCap.ladderSession.current.hintUsed = false;
    nearCap.ladderAdvance();
  }
  assert(presented <= 12, `接近上限時單場不可超過 12 題，實際 ${presented}`);
  assert(reasked || presented === 12, '接近上限時錯題應在上限內重出，或因上限用盡而停止');

  const firstPlay = await beginStandard(5, 'standard');
  const firstOrder = [];
  let guardFirst = 0;
  while (firstPlay.ladderSession.active && firstPlay.ladderSession.phase === 'ladder' && firstPlay.ladderSession.current && guardFirst++ < 20) {
    firstOrder.push(firstPlay.ladderSession.current.item.key);
    firstPlay.ladderSession.current.passed = true;
    firstPlay.ladderSession.current.hintUsed = false;
    firstPlay.ladderAdvance();
  }
  assert(firstOrder.join(',') === 'S:Q1,S:Q2,S:Q3,S:Q4,S:Q5', `第一次遊玩應維持原順序，實際 ${firstOrder.join(',')}`);

  const replay = await beginStandard(5, 'standard', {
    'S:Q2': { lv: 2, ok: 0, w: 1, h: 0, lastWrong: 1, t: Date.now() },
    'S:Q4': { lv: 2, ok: 1, w: 0, h: 2, lastWrong: 1, t: Date.now() },
    'S:Q9': { lv: 2, ok: 0, w: 3, h: 0, t: Date.now() }
  });
  const replayOrder = [];
  let guardReplay = 0;
  while (replay.ladderSession.active && replay.ladderSession.phase === 'ladder' && replay.ladderSession.current && guardReplay++ < 20) {
    replayOrder.push(replay.ladderSession.current.item.key);
    replay.ladderSession.current.passed = true;
    replay.ladderSession.current.hintUsed = false;
    replay.ladderAdvance();
  }
  assert(replayOrder.join(',') === 'S:Q2,S:Q4,S:Q1,S:Q3,S:Q5', `重玩應先出先前錯題或提示題，並忽略已不在題庫的舊題，實際 ${replayOrder.join(',')}`);
  assert(replay.__warmups[0].count === 5, '重玩熱身仍應是完整字卡');

  const noneWrong = await beginStandard(4, 'standard', {
    'S:Q1': { lv: 2, ok: 1, w: 0, h: 0, t: Date.now() },
    'S:Q2': { lv: 2, ok: 1, w: 0, h: 0, t: Date.now() }
  });
  assert(noneWrong.ladderSession.current.item.key === 'S:Q1', '沒有錯題時重玩順序應維持原樣');

  const corrected = await beginStandard(4, 'standard', {
    'S:Q2': { lv: 2, ok: 0, w: 2, h: 1, lastWrong: 0, t: Date.now() },
    'S:Q3': { lv: 2, ok: 0, w: 1, h: 0, lastWrong: 1, t: Date.now() }
  });
  assert(corrected.ladderSession.current.item.key === 'S:Q3', '上次已答對的舊錯題不可再優先，上次仍錯的題才先出');

  const overWrong = {};
  for (let i = 1; i <= 16; i++) overWrong[`S:Q${i}`] = { lv: 2, ok: 0, w: 1, h: 0, lastWrong: 1, t: Date.now() };
  const capped = await beginStandard(16, 'standard', overWrong);
  const cappedKeys = [];
  let guardCap = 0;
  while (capped.ladderSession.active && capped.ladderSession.phase === 'ladder' && capped.ladderSession.current && guardCap++ < 30) {
    cappedKeys.push(capped.ladderSession.current.item.key);
    capped.ladderSession.current.passed = true;
    capped.ladderSession.current.hintUsed = false;
    capped.ladderAdvance();
  }
  assert(cappedKeys.length <= 12, `錯題超過上限時仍不可超過句子跟讀 12 次作答，實際 ${cappedKeys.length}`);
  assert(cappedKeys.every(k => overWrong[k]), '全部都是上次錯題且沒有從未出過的題時，本場仍優先出錯題');
  assert(capped.ladderComputeStars() === 3, '錯題超過上限但本場全對，仍應以抽出題數拿到 3 星');

  const rotateStore = makeTestStorage();
  const rotateA = await beginStandard(16, 'standard', null, rotateStore);
  const rotateKeysA = rotateA.ladderSession.items.filter(i => !i.isReview).map(i => i.key);
  const rotateB = await beginStandard(16, 'standard', null, rotateStore);
  const rotateKeysB = rotateB.ladderSession.items.filter(i => !i.isReview).map(i => i.key);
  assert(rotateKeysA.length === 11 && rotateKeysB.length === 11, '超過上限時標準路線每次抽出 11 題，保留重出空位');
  assert(rotateKeysA.join(',') !== rotateKeysB.join(','), `重玩應輪替補上其他題，避免每次都抽同一批，實際 ${rotateKeysA.join(',')} / ${rotateKeysB.join(',')}`);

  const underCap = await beginStandard(8, 'standard');
  assert(underCap.ladderSession.totalItems === 8, '題數未超過上限時分母維持原本題數');
  assert(underCap.ladderSession.items.filter(i => !i.isReview).map(i => i.key).join(',') === 'S:Q1,S:Q2,S:Q3,S:Q4,S:Q5,S:Q6,S:Q7,S:Q8', '題數未超過上限時順序維持原樣');

  const room11 = await beginStandard(11, 'standard');
  assert(room11.ladderSession.items.filter(i => !i.isReview).length === 11, '11 題句子跟讀應保留全部題目');
  room11.ladderSession.current.passed = false;
  room11.ladderSession.current.hintUsed = false;
  const missed11 = room11.ladderSession.current.item.key;
  room11.ladderAdvance();
  const seen11 = [missed11];
  let guard11 = 0;
  while (room11.ladderSession.active && room11.ladderSession.phase === 'ladder' && room11.ladderSession.current && guard11++ < 20) {
    seen11.push(room11.ladderSession.current.item.key);
    room11.ladderSession.current.passed = true;
    room11.ladderSession.current.hintUsed = false;
    room11.ladderAdvance();
  }
  assert(seen11.filter(k => k === missed11).length === 2, `11 題關卡答錯後仍應重出，實際 ${seen11.join(',')}`);
  assert(seen11.length <= 12, `11 題關卡作答次數不可超過 12，實際 ${seen11.length}`);

  const room12 = await beginStandard(12, 'standard');
  room12.ladderSession.current.passed = false;
  room12.ladderSession.current.hintUsed = false;
  const missed12 = room12.ladderSession.current.item.key;
  room12.ladderAdvance();
  const seen12 = [missed12];
  let guard12 = 0;
  while (room12.ladderSession.active && room12.ladderSession.phase === 'ladder' && room12.ladderSession.current && guard12++ < 20) {
    seen12.push(room12.ladderSession.current.item.key);
    room12.ladderSession.current.passed = true;
    room12.ladderSession.current.hintUsed = false;
    room12.ladderAdvance();
  }
  assert(seen12.filter(k => k === missed12).length === 2, `12 題滿上限關卡答錯後仍應重出，實際 ${seen12.join(',')}`);
  assert(seen12.length <= 12, `12 題關卡作答次數不可超過 12，實際 ${seen12.length}`);

  const mixedWrong = {};
  for (let i = 1; i <= 11; i++) mixedWrong[`S:Q${i}`] = { lv: 2, ok: 0, w: 1, h: 0, lastWrong: 1, t: Date.now() };
  const mixedStore = makeTestStorage();
  const mixedA = await beginStandard(16, 'standard', mixedWrong, mixedStore);
  const mixedKeysA = mixedA.ladderSession.items.filter(i => !i.isReview).map(i => i.key);
  const mixedB = await beginStandard(16, 'standard', mixedWrong, mixedStore);
  const mixedKeysB = mixedB.ladderSession.items.filter(i => !i.isReview).map(i => i.key);
  assert(mixedKeysA.some(k => !mixedWrong[k]), `錯題超過上限時仍應抽到從未出過的題，實際 ${mixedKeysA.join(',')}`);
  assert(mixedKeysA.join(',') !== mixedKeysB.join(','), '錯題超過上限時，從未出過的題應在重玩間輪替');

  const challengePerfect = await beginStandard(16, 'direct');
  const challengeKeys = challengePerfect.ladderSession.items.filter(i => !i.isReview).map(i => i.key);
  assert(challengeKeys.length === 8, `16 題句子跟讀直接挑戰應抽出 8 題，實際 ${challengeKeys.length}`);
  let challengeGuard = 0;
  while (challengePerfect.ladderSession.active && challengePerfect.ladderSession.phase === 'ladder' && challengePerfect.ladderSession.current && challengeGuard++ < 20) {
    assert(challengePerfect.ladderSession.current.stage === 3, '直接挑戰抽出後仍只考第 3 階');
    challengePerfect.ladderSession.current.passed = true;
    challengePerfect.ladderSession.current.hintUsed = false;
    challengePerfect.ladderAdvance();
  }
  assert(challengePerfect.ladderComputeStars() === 3, `16 題句子跟讀直接挑戰全對應得 3 星，實際 ${challengePerfect.ladderComputeStars()}`);
  const challengeXp = challengePerfect.calcDirectChallengeXp(8, 8, 0, 3);
  assert(challengeXp === 344, `抽出 8 題完美直接挑戰 XP 應為 344，實際 ${challengeXp}`);
  assert(challengePerfect.grantDirectChallengeXp(challengeXp, 430) === 0, '舊的較高 bestChallengeXp 不可被較小抽出場次再次發放');

  const challengeWrong = {
    'S:Q2': { lv: 3, ok: 0, w: 1, h: 0, lastWrong: 1, t: Date.now() },
    'S:Q5': { lv: 3, ok: 1, w: 0, h: 3, t: Date.now() }
  };
  const challengeStore = makeTestStorage();
  const challengeReplay = await beginStandard(16, 'direct', challengeWrong, challengeStore);
  const challengeReplayKeys = challengeReplay.ladderSession.items.filter(i => !i.isReview).map(i => i.key);
  assert(challengeReplayKeys[0] === 'S:Q2', `直接挑戰重玩應先出先前失敗題，實際 ${challengeReplayKeys.join(',')}`);
  assert(!challengeReplayKeys.includes('S:Q5') || challengeReplayKeys.indexOf('S:Q5') > 0, '直接挑戰不應把只有提示、沒有答錯的題當成失敗題優先');
  const challengeReplay2 = await beginStandard(16, 'direct', challengeWrong, challengeStore);
  const challengeReplayKeys2 = challengeReplay2.ladderSession.items.filter(i => !i.isReview).map(i => i.key);
  assert(challengeReplayKeys.join(',') !== challengeReplayKeys2.join(','), '直接挑戰連續重玩應輪替補上其他題');

  const directUnder = await beginStandard(8, 'direct');
  assert(directUnder.ladderSession.items.filter(i => !i.isReview).length === 8, '直接挑戰題數未超過上限時應維持原本題數');

  const directReplay = await beginStandard(4, 'direct', {
    'S:Q3': { lv: 3, ok: 0, w: 1, h: 0, lastWrong: 1, t: Date.now() }
  });
  assert(directReplay.ladderSession.current.stage === 3, '直接挑戰重玩仍只考第 3 階');
  assert(directReplay.ladderSession.current.item.key === 'S:Q3', '直接挑戰重玩可把先前錯題排前面，但不改每題一次規則');
  directReplay.ladderSession.current.passed = false;
  directReplay.ladderSession.current.hintUsed = false;
  const directKey = directReplay.ladderSession.current.item.key;
  directReplay.ladderAdvance();
  let directRepeats = 0;
  let guardDirect = 0;
  while (directReplay.ladderSession.active && directReplay.ladderSession.phase === 'ladder' && directReplay.ladderSession.current && guardDirect++ < 10) {
    if (directReplay.ladderSession.current.item.key === directKey) directRepeats++;
    directReplay.ladderSession.current.passed = true;
    directReplay.ladderSession.current.hintUsed = false;
    directReplay.ladderAdvance();
  }
  assert(directRepeats === 0, '直接挑戰答錯後仍不可重出');
}

function loadWordChoiceContext(store) {
  const ctx = loadLadderContext(null, store.local);
  ctx.currentConfig.mode = 'word_choice';
  ctx.currentConfig.level = '1A';
  ctx.currentConfig.unit_id = '1';
  ctx.currentConfig.lesson = '1';
  ctx.currentConfig.lang = 'zh';
  ctx.stopSpeechRecognition = () => {};
  ctx.stopChallengeTimer = () => {};
  ctx.resetSpeechEvalButtons = () => {};
  ctx.restoreRecordingControls = () => {};
  ctx.onActiveQuestionChanged = () => {};
  ctx.refreshPeekCards = () => {};
  ctx.closeGearDropdowns = () => {};
  ctx.startChallengeTimer = () => {};
  ctx.getModeTagText = () => '';
  ctx.PRAISE_PASS_MESSAGES = ['ok'];
  ctx.RETRY_FAIL_MESSAGES = ['no'];
  ctx.playSfx = () => {};
  ctx.getWordTranslation = (item) => (item && item.zh_tw) || '';
  ctx.cleanStringForCompare = (s) => String(s || '').replace(/\s+/g, '').trim();
  ctx.sampleUnique = (arr, n, exclude) => (arr || []).filter(x => x && x !== exclude).slice(0, n);
  ctx.ensureDataIndexes = () => ({ wordChoiceValues: { zh: [], en: [], ja: [], pron: [] } });
  ctx.getIndexedItems = () => store.words.slice();
  ctx.markQuestionAnswered = () => {
    if (ctx.ladderSession.active) ctx.ladderMarkPassed();
    ctx.isCurrentQuestionAnswered = true;
  };
  ctx.document.createDocumentFragment = () => ({ appendChild() {} });
  ctx.document.querySelectorAll = () => [];
  ctx.db = {
    collection() {
      return {
        doc() {
          return {
            collection() {
              return {
                doc(id) {
                  return {
                    async get() {
                      const data = store.docs.get(id);
                      if (!data) return { exists: false, data: () => ({}) };
                      return { exists: true, data: () => JSON.parse(JSON.stringify(data)) };
                    },
                    async set(payload) {
                      const prev = store.docs.get(id) || { items: {} };
                      store.docs.set(id, {
                        items: Object.assign({}, prev.items || {}, JSON.parse(JSON.stringify(payload.items || {}))),
                        updatedAt: payload.updatedAt
                      });
                      store.writes.push(JSON.parse(JSON.stringify(payload)));
                    }
                  };
                }
              };
            },
            async set() { return; }
          };
        }
      };
    }
  };
  vm.runInContext(read('js/features/word.js'), ctx);
  return ctx;
}

async function startWordChoiceRun(ctx) {
  ctx.__finished = false;
  ctx.ladderResetSession();
  ctx.ladderSession.active = true;
  ctx.ladderSession.route = 'standard';
  ctx.ladderSession.mode = 'word_choice';
  ctx.ladderSession.lesson = '1';
  ctx.ladderSession.lessonKey = ctx.ladderLessonKey('1', 'word_choice', '1');
  ctx.ladderSession.kind = 'W';
  ctx.startWordChallenge('word_choice');
  for (let i = 0; i < 40 && !ctx.ladderSession.current; i++) await new Promise(r => setTimeout(r, 10));
}

async function testWordChoiceReplaySaveLoad() {
  const words = [
    { level: '1A', unit_id: '01', lesson: '01', text: '시간', zh_tw: '時間' },
    { level: '1A', unit_id: '01', lesson: '01', text: '핸드폰', zh_tw: '手機' },
    { level: '1A', unit_id: '01', lesson: '01', text: '담요', zh_tw: '毛毯' },
    { level: '1A', unit_id: '01', lesson: '01', text: '지금', zh_tw: '現在' },
    { level: '1A', unit_id: '01', lesson: '01', text: '지우개', zh_tw: '橡皮擦' },
    { level: '1A', unit_id: '01', lesson: '01', text: '약국', zh_tw: '藥局' },
    { level: '1A', unit_id: '01', lesson: '01', text: '자리', zh_tw: '位置' },
    { level: '1A', unit_id: '01', lesson: '01', text: '와인', zh_tw: '紅酒' }
  ];
  const store = { words, docs: new Map(), writes: [], local: makeTestStorage() };
  const first = loadWordChoiceContext(store);
  await startWordChoiceRun(first);
  let wineMisses = 0;
  let guard = 0;
  while (first.ladderSession.active && first.ladderSession.phase === 'ladder' && first.ladderSession.current && guard++ < 30) {
    const item = first.ladderSession.current.item.ref;
    const miss = item.text === '와인';
    first.checkWordChoiceAnswer(miss ? '位置' : item.zh_tw);
    if (miss) {
      wineMisses++;
      assert(first.ladderSession.current.passed === false, '單字選擇答錯時不應記成通過');
    }
    first.nextWordQuestion();
    if (miss && wineMisses === 1) {
      const wineItem = (first.ladderSession.coreBank || []).find(it => it.ref && it.ref.text === '와인');
      assert(wineItem && wineItem.lastWrong === 1, '單字選擇第一次答錯並按下一題後，應寫入 lastWrong 1');
    }
    await new Promise(r => setTimeout(r, 0));
    if (first.__finished) break;
  }
  assert(wineMisses === 2, `同一題單字選擇應能連續錯兩次，實際 ${wineMisses}`);
  for (let i = 0; i < 40 && !store.docs.size; i++) await new Promise(r => setTimeout(r, 10));
  const saved = [...store.docs.values()][0];
  const wineState = saved && Object.keys(saved.items || {}).map(k => saved.items[k]).find(st => st && st.w === 2);
  assert(wineState && wineState.lastWrong === 1, '結算存檔應把連續答錯的單字寫成 lastWrong 1');

  const replay = loadWordChoiceContext(store);
  await startWordChoiceRun(replay);
  const warm = (replay.__warmups || []).find(w => w.mode === 'warmup');
  assert(warm && warm.texts[0] === '와인', `重進關卡時熱身第一張應是上次錯題，實際 ${warm && warm.texts.join(',')}`);
  assert(replay.ladderSession.current && replay.ladderSession.current.item.ref.text === '와인', '重進關卡後第一題應是上次連續答錯的單字');
  const loaded = replay.ladderSession.current.item.prev;
  assert(loaded && loaded.lastWrong === 1, '重新載入後 prev.lastWrong 應為 1');
}

function testSettlementHidesQuestionView() {
  const settlement = read('js/features/settlement.js');
  const nav = read('js/features/roadmap-navigation.js');
  const word = read('js/features/word.js');
  assert(/hideQuestionViewsBehindSettlement\(\)/.test(settlement), '結算開啟時應隱藏背後的題目畫面');
  assert(/restoreQuestionViewsAfterSettlement/.test(nav), '重新進入關卡時應恢復題目畫面');
  assert(/isSettlementOpen\(\)/.test(word), '結算開啟時下一題不可再被觸發');
  assert(/step-quiz-trace/.test(settlement), '結算開啟時也應隱藏字母臨摹畫面');
  const ladderSrc = read('js/features/ladder.js');
  assert(/waitForAnswerSfx\(1500\)\.then\(proceed\)/.test(ladderSrc) && /isSettlementOpen\(\)/.test(ladderSrc), '等待答題音結束後仍應再確認結算是否已打開');

  const pages = {};
  ['step-quiz-shadow', 'step-quiz-word-shadow', 'step-quiz-word-choice', 'step-quiz-blocks', 'step-quiz-sentence-chat', 'step-quiz-trace'].forEach(id => {
    pages[id] = {
      id,
      classList: {
        _s: new Set(['active']),
        add(c) { this._s.add(c); },
        remove(c) { this._s.delete(c); },
        contains(c) { return this._s.has(c); }
      },
      setAttribute() {},
      removeAttribute() {}
    };
  });
  const nextBtn = { style: { display: 'inline-block' }, disabled: false };
  const modal = { classList: { contains(c) { return c === 'show'; } } };
  const context = {
    console,
    byId(id) { return id === 'modal-challenge-settlement' ? modal : pages[id] || null; },
    document: { querySelectorAll(sel) { return sel === '.btn-nav-next' ? [nextBtn] : []; } },
    setText() {},
    openModal() {},
    playSfx() {},
    ladderRenderSettlement() {},
    formatDurationCN() { return ''; }
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(settlement, context);
  context.hideQuestionViewsBehindSettlement();
  assert(pages['step-quiz-word-shadow'].classList.contains('active') === false, '結算顯示後單字跟讀題目畫面應隱藏');
  assert(pages['step-quiz-shadow'].classList.contains('active') === false, '結算顯示後句子跟讀題目畫面應隱藏');
  assert(pages['step-quiz-word-choice'].classList.contains('active') === false, '結算顯示後單字選擇題目畫面應隱藏');
  assert(pages['step-quiz-blocks'].classList.contains('active') === false, '結算顯示後字塊重組題目畫面應隱藏');
  assert(pages['step-quiz-sentence-chat'].classList.contains('active') === false, '結算顯示後對話挑戰題目畫面應隱藏');
  assert(pages['step-quiz-trace'].classList.contains('active') === false, '結算顯示後字母臨摹畫面應隱藏');
  assert(nextBtn.disabled === true && nextBtn.style.display === 'none', '結算顯示後下一題不可操作');
  context.restoreQuestionViewsAfterSettlement();
  pages['step-quiz-word-shadow'].classList.add('active');
  assert(nextBtn.disabled === false, '重新進入關卡後下一題應恢復可按');
  assert(pages['step-quiz-word-shadow'].classList.contains('active') === true, '重新進入關卡後題目畫面應再顯示');
}

async function main() {
  testMarkup();
  testSettlementHidesQuestionView();
  await testStandardRoute();
  await testWordChoiceReplaySaveLoad();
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
