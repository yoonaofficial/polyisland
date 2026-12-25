#!/usr/bin/env node
/*
 * iPhone 播放／錄音輪替回歸測試（不需安裝套件）
 * 用法：node tools/test-ios-audio-session.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
let passed = 0;

function assert(cond, message) {
  if (cond) { passed++; return; }
  failures.push(message);
  console.error(`[FAIL] ${message}`);
}

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

function makeButton(id) {
  return {
    id,
    disabled: false,
    style: {},
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    setAttribute() {},
    addEventListener() {}
  };
}

class FakeAudio {
  constructor(src) {
    this.src = src || '';
    this.paused = true;
    this.muted = false;
    this.volume = 1;
    this.currentTime = 0;
    this.onended = null;
    this.onerror = null;
    this.preload = '';
    this.playsInline = false;
    FakeAudio.instances.push(this);
  }
  play() {
    this.paused = false;
    FakeAudio.playCount++;
    return Promise.resolve();
  }
  pause() { this.paused = true; }
  addEventListener() {}
}
FakeAudio.instances = [];
FakeAudio.playCount = 0;

function loadAudioContext(options = {}) {
  const buttons = [makeButton('rec')];
  const document = {
    hidden: false,
    body: { appendChild() {} },
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll(sel) { return sel === '.btn-record' ? buttons : []; },
    addEventListener() {},
    createElement() { return makeButton('el'); }
  };
  const context = {
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Date,
    Math,
    document,
    navigator: { userAgent: options.ua || 'Mozilla/5.0' },
    location: { search: '', hostname: 'localhost' },
    currentConfig: { category: 'korean', mode: 'word_shadow', level: '1A' },
    isRecording: false,
    Audio: FakeAudio,
    speechSynthesis: { cancel() {}, speak() {}, getVoices() { return []; }, addEventListener() {} },
    SpeechSynthesisUtterance: function () {},
    currentAudioInstance: null,
    activeSpeechUtterance: null,
    cachedVoices: []
  };
  context.window = context;
  context.globalThis = context;
  let busy = false;
  context.setAudioPlaybackBusy = (v) => {
    busy = !!v;
    buttons.forEach(b => { b.disabled = !!v; });
  };
  context.stopSpeechRecognition = () => { context.__stopped = (context.__stopped || 0) + 1; };
  context.showCoinToast = () => {};
  vm.createContext(context);
  vm.runInContext(read('js/services/audio.js'), context);
  context.__buttons = buttons;
  context.__busy = () => busy;
  return context;
}

async function testTurnTaking() {
  FakeAudio.instances = [];
  FakeAudio.playCount = 0;
  const ctx = loadAudioContext();
  ctx.playSfx('correct');
  assert(ctx.__busy() === true, '答對音播放中應鎖住錄音');
  assert(ctx.__buttons[0].disabled === true, '聲音播放中錄音鍵應停用');
  const playing = FakeAudio.instances[FakeAudio.instances.length - 1];
  assert(playing && playing.paused === false, '答對音應開始播放');

  let advanced = false;
  const wait = ctx.waitForAnswerSfx(1500).then(() => { advanced = true; });
  await new Promise(r => setTimeout(r, 20));
  assert(advanced === false, '答對音尚未結束前不可進入下一題');
  playing.onended();
  await wait;
  assert(advanced === true, '答對音 ended 後才可進入下一題');
  assert(ctx.__busy() === false, '答對音結束後應解除錄音鎖');
  assert(ctx.__buttons[0].disabled === false, '提示音與答題音都結束後錄音鍵才可再按');

  ctx.isRecording = true;
  const before = FakeAudio.playCount;
  ctx.playSfx('warning');
  ctx.playAudioOrTTS('', '안녕', 0.85);
  assert(FakeAudio.playCount === before, '錄音進行中不可播放答題音或題目音');
  assert(ctx.__stopped == null, '錄音進行中播放請求不可順便停止辨識');
}

async function testStaleSfxDropped() {
  FakeAudio.instances = [];
  const ctx = loadAudioContext();
  ctx.playSfx('correct');
  const old = FakeAudio.instances[FakeAudio.instances.length - 1];
  assert(old && old.paused === false, '換題前答對音應正在播放');
  ctx.noteQuestionAudioChanged();
  assert(old.paused === true, '換題後上一題正在播放的答對音應停止');
  const before = FakeAudio.playCount;
  await Promise.resolve();
  assert(old.paused === true, '換題後舊的答對音不可再繼續播放');
  assert(FakeAudio.playCount === before, '換題後不可再補播上一題的答題音');
}

async function testWebAudioSfxFallback() {
  FakeAudio.instances = [];
  FakeAudio.playCount = 0;
  const ctx = loadAudioContext();
  let started = 0;
  ctx.AudioContext = function () {
    this.state = 'suspended';
    this.destination = {};
    this.resume = () => { this.state = 'running'; return Promise.resolve(); };
    this.decodeAudioData = async () => ({ duration: 0.2 });
    this.createGain = () => ({ gain: { value: 1 }, connect() {} });
    this.createBufferSource = () => ({
      connect() {},
      start() { started++; },
      stop() {},
      onended: null
    });
  };
  ctx.fetch = async () => ({ arrayBuffer: async () => new ArrayBuffer(8) });
  ctx.currentAudioInstance = null;
  ctx.activeSpeechUtterance = null;
  ctx.unlockAudioOnce();
  await new Promise(r => setTimeout(r, 80));
  const playsAfterUnlock = FakeAudio.playCount;
  ctx.playSfx('correct');
  await new Promise(r => setTimeout(r, 20));
  assert(started === 1, '解鎖後答對音應優先用 Web Audio buffer 播放');
  assert(FakeAudio.playCount === playsAfterUnlock, 'Web Audio 可用時不應先走原本的 audio 播放');

  FakeAudio.playCount = 0;
  const fallback = loadAudioContext();
  fallback.currentAudioInstance = null;
  fallback.activeSpeechUtterance = null;
  fallback.playSfx('warning');
  assert(FakeAudio.playCount === 1, 'Web Audio 尚未就緒時應保留原本 audio 播放作為後備');

  FakeAudio.playCount = 0;
  const interrupted = loadAudioContext();
  let interruptedStarts = 0;
  interrupted.currentAudioInstance = null;
  interrupted.activeSpeechUtterance = null;
  interrupted.AudioContext = function () {
    this.state = 'interrupted';
    this.destination = {};
    this.resume = () => Promise.reject(new Error('resume failed'));
    this.decodeAudioData = async () => ({ duration: 0.2 });
    this.createGain = () => ({ gain: { value: 1 }, connect() {} });
    this.createBufferSource = () => ({
      connect() {},
      start() { interruptedStarts++; },
      stop() {},
      onended: null
    });
  };
  interrupted.fetch = async () => ({ arrayBuffer: async () => new ArrayBuffer(8) });
  interrupted.unlockAudioOnce();
  await new Promise(r => setTimeout(r, 80));
  const playsBeforeInterrupted = FakeAudio.playCount;
  interrupted.playSfx('correct');
  await new Promise(r => setTimeout(r, 350));
  assert(interruptedStarts === 0, 'AudioContext 無法恢復時不應繼續用無聲的 buffer 播放');
  assert(FakeAudio.playCount === playsBeforeInterrupted + 1, 'resume 失敗或逾時後應改用原本的 audio 後備播放');
}

async function testMicReleaseDelay() {
  FakeAudio.instances = [];
  FakeAudio.playCount = 0;
  const ctx = loadAudioContext();
  ctx.noteMicReleased();
  ctx.playSfx('correct');
  assert(FakeAudio.playCount === 0, '麥克風剛釋放時不可立刻播放答題音');
  assert(ctx.__busy() === true, '等待麥克風釋放期間仍應鎖住錄音');
  await new Promise(r => setTimeout(r, 340));
  assert(FakeAudio.playCount === 1, '麥克風釋放約 300ms 後才播放答題音');
}

async function testSpeechRecoveryThenTyping() {
  let created = 0;
  const instances = [];
  function FakeRecognition() {
    created++;
    this.start = () => {};
    this.stop = () => {};
    this.abort = () => {};
    instances.push(this);
  }
  const document = {
    hidden: false,
    body: { appendChild() {} },
    getElementById() { return { innerText: '', style: {}, classList: { toggle() {} }, closest() { return null; } }; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    createElement() { return { style: {}, classList: { toggle() {} } }; }
  };
  const context = {
    console, setTimeout, clearTimeout, Promise, Date, Math, document,
    navigator: { userAgent: 'Mozilla/5.0', mediaDevices: null },
    location: { search: '', hostname: 'localhost' },
    isSecureContext: true,
    currentConfig: { category: 'korean', mode: 'word_shadow', level: '1A' },
    wordQuestions: [{ text: '안녕' }],
    wordIndex: 0,
    questions: [],
    currentIndex: 0,
    isRecording: false,
    isStartingRecording: false,
    isToggling: false,
    isCurrentQuestionAnswered: false,
    recognition: null,
    mediaRecorder: null,
    recordedAudioChunks: [],
    userRecordedAudioUrl: null,
    lastRecognizedSpeechText: '',
    micGraceUntil: 0,
    answerInputMode: 'voice',
    localStorage: { getItem() { return null; }, setItem() {} },
    SpeechRecognition: FakeRecognition,
    webkitSpeechRecognition: FakeRecognition
  };
  context.window = context;
  context.showCoinToast = () => {};
  context.showMicUserMessage = (msg) => { context.__msg = msg; };
  context.applyAnswerModeUI = () => {};
  context.switchAnswerModeToTyping = () => { context.answerInputMode = 'type'; };
  context.getRecognitionLocaleForTarget = () => 'ko-KR';
  context.getCurrentSpeechTargetText = () => '안녕';
  context.stopAllAudioPlayback = () => {};
  context.revokeUserAudioUrl = () => {};
  vm.createContext(context);
  vm.runInContext(read('js/services/speech-recognition.js'), context);
  context.requestToggleRecording();
  await new Promise(r => setTimeout(r, 30));
  assert(created === 1, '第一次按錄音應建立辨識物件');
  await new Promise(r => setTimeout(r, 1100));
  assert(created === 2, `1 秒內沒有 onstart 時應重建辨識並重試一次，實際建立 ${created} 次`);
  await new Promise(r => setTimeout(r, 1100));
  assert(context.answerInputMode === 'type', '重試仍失敗後應改用打字作答');
  assert(created === 2, '改用打字後不可再無限重建辨識');

  const layout = read('js/features/answer-layout.js');
  const autoFn = layout.slice(layout.indexOf('function switchAnswerModeToTyping'), layout.indexOf('function toggleAnswerMode'));
  assert(!/localStorage\.setItem\('preferred_answer_mode'/.test(autoFn), '辨識失敗後的自動改打字不可寫入 preferred_answer_mode');
  assert(/function toggleAnswerMode[\s\S]*localStorage\.setItem\('preferred_answer_mode'/.test(layout), '手動切換打字仍應記住選擇');
}

function testIOSSafariMediaRecorderGuard() {
  const speech = read('js/services/speech-recognition.js');
  assert(/function isIOSSafariBrowser\(/.test(speech), '應以 UA 判斷 iOS 瀏覽器');
  assert(/if \(!isIOSSafariBrowser\(\)\) \{\s*try \{ startMediaRecording\(\); \}/.test(speech), '只有非 iOS 瀏覽器才啟動備份 MediaRecorder');
  assert(/startMediaRecording\(\)/.test(speech), '其他平台仍保留原本的 MediaRecorder 備份錄音');

  const context = { navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1', platform: 'iPhone', maxTouchPoints: 5 }, console, setTimeout, clearTimeout };
  context.window = context;
  context.document = { getElementById() { return null; }, querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {} };
  vm.createContext(context);
  vm.runInContext(speech, context);
  assert(context.isIOSSafariBrowser() === true, 'iPhone Safari 應判定為 iOS Safari');
  context.navigator.userAgent = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
  context.navigator.platform = 'Linux armv8l';
  assert(context.isIOSSafariBrowser() === false, 'Android Chrome 不應套用 iOS 的備份錄音限制');
  context.navigator.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1';
  context.navigator.platform = 'iPhone';
  context.navigator.maxTouchPoints = 5;
  assert(context.isIOSSafariBrowser() === true, 'iPhone 上的 Chrome 也應停用備份 MediaRecorder');
  context.navigator.userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
  context.navigator.platform = 'MacIntel';
  context.navigator.maxTouchPoints = 5;
  assert(context.isIOSSafariBrowser() === true, 'iPadOS 桌面 UA 且支援觸控時應視為 iOS');
}

async function testNextButtonLockedDuringSfxWait() {
  const ctx = loadAudioContext();
  const nextBtn = { disabled: false, style: {} };
  ctx.document.querySelectorAll = (sel) => sel === '.btn-nav-next' ? [nextBtn] : (sel === '.btn-record' ? ctx.__buttons : []);
  ctx.playSfx('correct');
  assert(ctx.lockNextButtonsForAdvance() === true, '第一次下一題應取得前進鎖');
  assert(nextBtn.disabled === true, '等待答題音期間下一題應停用');
  assert(ctx.lockNextButtonsForAdvance() === false, '等待期間再次點下一題應被擋住');
  ctx.unlockNextButtonsAfterAdvance();
  assert(nextBtn.disabled === false, '前進完成後下一題應恢復可按');

  const word = read('js/features/word.js');
  const sentence = read('js/features/sentence-quiz.js');
  const chat = read('js/features/dialogue.js');
  const ladder = read('js/features/ladder.js');
  assert(/lockNextButtonsForAdvance/.test(word) && /lockNextButtonsForAdvance/.test(sentence) && /lockNextButtonsForAdvance/.test(chat) && /lockNextButtonsForAdvance/.test(ladder), '四條下一題路徑都應在等待期間鎖住並防止重入');
}

async function main() {
  await testTurnTaking();
  await testNextButtonLockedDuringSfxWait();
  await testStaleSfxDropped();
  await testMicReleaseDelay();
  await testWebAudioSfxFallback();
  await testSpeechRecoveryThenTyping();
  testIOSSafariMediaRecorderGuard();
  if (failures.length) {
    console.error(`\nFAILED: ${failures.length} 項失敗，${passed} 項通過`);
    process.exit(1);
  }
  console.log(`PASSED: ${passed} 項檢查全部通過`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
