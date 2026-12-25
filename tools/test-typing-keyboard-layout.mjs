#!/usr/bin/env node
/*
 * iPhone X 打字模式鍵盤版面檢查
 * 用法：node tools/test-typing-keyboard-layout.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { webkit, devices } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const artifactDir = '/opt/cursor/artifacts';
fs.mkdirSync(artifactDir, { recursive: true });

const mime = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.json': 'application/json'
};

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const filePath = path.join(root, urlPath === '/' ? 'index.html' : urlPath);
  if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404);
    res.end('missing');
    return;
  }
  res.writeHead(200, { 'content-type': mime[path.extname(filePath)] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const types = [
  { name: 'shadow', page: 'step-quiz-shadow', input: '#input-answer-typed-shadow', question: '#step-quiz-shadow .sl-card', submit: '#step-quiz-shadow .answer-submit-btn' },
  { name: 'word_shadow', page: 'step-quiz-word-shadow', input: '#input-answer-typed-word-shadow', question: '#step-quiz-word-shadow .sl-card', submit: '#step-quiz-word-shadow .answer-submit-btn' },
  { name: 'word_choice', page: 'step-quiz-word-choice', input: '#input-word-choice-typed', question: '#step-quiz-word-choice .sl-card', submit: '#btn-submit-word-choice-typed' },
  { name: 'blocks', page: 'step-quiz-blocks', input: '#input-block-typed', question: '#step-quiz-blocks .sl-card', submit: '#btn-check-block' },
  { name: 'sentence_chat', page: 'step-quiz-sentence-chat', input: '#input-answer-typed-chat', question: '#step-quiz-sentence-chat .sl-card', submit: '#step-quiz-sentence-chat .answer-submit-btn' }
];

const browser = await webkit.launch();
const context = await browser.newContext({
  ...devices['iPhone X'],
  viewport: { width: 375, height: 812 }
});
const page = await context.newPage();
await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded' });
await page.addStyleTag({ content: '.step-page{display:none} .step-page.active{display:block}' });
await page.addScriptTag({ path: path.join(root, 'js/core/01-performance.js') });
await page.addScriptTag({ path: path.join(root, 'js/features/answer-layout.js') });

const results = [];
let failed = false;

async function showType(type) {
  await page.evaluate((type) => {
    document.querySelectorAll('.step-page').forEach(el => {
      el.classList.remove('active');
      el.style.display = 'none';
    });
    const pageEl = document.getElementById(type.page);
    pageEl.classList.add('active');
    pageEl.style.display = 'block';
    document.body.dataset.answerMode = 'type';
    const input = document.querySelector(type.input);
    const box = input && input.closest('.answer-typing-box, #area-word-choice-type, #area-block-type-mode');
    if (box) box.style.display = 'flex';
    if (input) {
      input.style.display = 'block';
      input.disabled = false;
    }
    const submit = document.querySelector(type.submit);
    if (submit) submit.style.display = 'flex';
    if (type.page === 'step-quiz-word-choice') {
      pageEl.classList.add('wc-typed');
      const choices = document.getElementById('container-word-choices');
      if (choices) choices.style.display = 'none';
      const area = document.getElementById('area-word-choice-type');
      if (area) area.style.display = 'block';
    }
    if (type.page === 'step-quiz-blocks') {
      const click = document.getElementById('area-block-click-mode');
      const typed = document.getElementById('area-block-type-mode');
      if (click) click.style.display = 'none';
      if (typed) typed.style.display = 'block';
    }
    window.dispatchEvent(new Event('resize'));
  }, type);
}

const addressCases = [
  { name: 'address-top', closedH: 812, openH: 330 },
  { name: 'address-bottom', closedH: 762, openH: 280 }
];

for (const address of addressCases) {
  for (const keyboard of ['closed', 'open']) {
    const height = keyboard === 'open' ? address.openH : address.closedH;
    await page.setViewportSize({ width: 375, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    for (const type of types) {
      await showType(type);
      await page.evaluate((keyboard) => {
        document.documentElement.classList.toggle('is-keyboard-open', keyboard === 'open');
        const vv = window.visualViewport;
        document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
        document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
        window.dispatchEvent(new Event('resize'));
        document.documentElement.classList.toggle('is-keyboard-open', keyboard === 'open');
      }, keyboard);
      const measured = await page.evaluate(({ type, keyboard }) => {
        document.documentElement.classList.toggle('is-keyboard-open', keyboard === 'open');
        const vvNow = window.visualViewport;
        document.documentElement.style.setProperty('--vvh', Math.round(vvNow.height) + 'px');
        document.documentElement.style.setProperty('--vvtop', Math.round(vvNow.offsetTop) + 'px');
        if (typeof window.syncLevelColumn === 'function') window.syncLevelColumn();
        if (typeof window.syncQuestionScroll === 'function') window.syncQuestionScroll();
        const submit = document.querySelector(type.submit);
        const input = document.querySelector(type.input);
        const question = document.querySelector(type.question);
        const next = document.querySelector('#' + type.page + ' .btn-nav-next');
        const vv = window.visualViewport;
        const rect = (el) => {
          const r = el.getBoundingClientRect();
          return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
        };
        const hits = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        const sr = rect(submit);
        const ir = rect(input);
        const qr = rect(question);
        return {
          submitBottom: sr.bottom,
          submitTop: sr.top,
          inputBottom: ir.bottom,
          questionBottom: qr.bottom,
          nextBottom: next ? next.getBoundingClientRect().bottom : null,
          vvHeight: vv.height,
          vvTop: vv.offsetTop,
          limit: vv.height - 8,
          hitsInput: hits(sr, ir) || hits(ir, qr),
          hitsQuestion: hits(sr, qr),
          inputHeight: Math.round(input.getBoundingClientRect().height),
          questionScroll: question.scrollHeight,
          questionClient: question.clientHeight,
          questionBox: question.scrollHeight,
          onScreen: [sr, ir, qr].every(r => r.top >= -0.5 && r.bottom <= vv.height + 0.5)
        };
      }, { type, keyboard });
      const ok = measured.submitBottom <= measured.limit + 0.5;
      const label = `${address.name} keyboard-${keyboard} ${type.name} submit.bottom ${measured.submitBottom.toFixed(1)} <= vv.height-8 ${measured.limit.toFixed(1)}`;
      results.push({ address: address.name, keyboard, type: type.name, ...measured, ok });
      if (!ok) {
        failed = true;
        console.error('[FAIL]', label);
      } else {
        console.log('[OK]', label);
      }
      const clear = !measured.hitsInput && !measured.hitsQuestion;
      const clearLabel = `${address.name} keyboard-${keyboard} ${type.name} input.bottom ${measured.inputBottom.toFixed(1)} submit.top ${measured.submitTop.toFixed(1)} question.bottom ${measured.questionBottom.toFixed(1)}`;
      if (!clear || !measured.onScreen) {
        failed = true;
        console.error('[FAIL] overlap or offscreen', clearLabel, JSON.stringify(measured));
      } else {
        console.log('[OK] no overlap', clearLabel);
      }
      const overflowCase = keyboard === 'open' && address.name === 'address-bottom';
      const scrolled = measured.questionScroll > measured.questionClient;
      if (measured.inputHeight !== 38) {
        failed = true;
        console.error('[FAIL] input height', type.name, measured.inputHeight);
      }
      if (!overflowCase && scrolled) {
        failed = true;
        console.error('[FAIL] question scroll', address.name, keyboard, type.name, measured.questionScroll, measured.questionClient);
      } else {
        console.log('[OK] question scroll', address.name, keyboard, type.name, measured.questionScroll, measured.questionClient, scrolled ? 'overflow' : 'fit');
      }
      const edges = await page.evaluate(({ type, keyboard }) => {
        document.documentElement.classList.toggle('is-keyboard-open', keyboard === 'open');
        const vv = window.visualViewport;
        document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
        document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
        if (typeof window.syncLevelColumn === 'function') window.syncLevelColumn();
        if (typeof window.syncQuestionScroll === 'function') window.syncQuestionScroll();
        const pageEl = document.getElementById(type.page);
        const question = document.querySelector(type.question);
        const input = document.querySelector(type.input);
        const submit = document.querySelector(type.submit);
        const edge = (el) => {
          if (!el) return null;
          const r = el.getBoundingClientRect();
          if (getComputedStyle(el).display === 'none' || r.width < 1) return null;
          return { left: +r.left.toFixed(1), right: +r.right.toFixed(1) };
        };
        const ans = pageEl.querySelector('.ans-row, .wc-zone, .blk-stage');
        const act = pageEl.querySelector('.act-row');
        const before = {
          question: edge(question),
          input: edge(input),
          ans: edge(ans),
          act: edge(act),
          submit: edge(submit)
        };
        const result = pageEl.querySelector('.result-box');
        if (result) {
          result.classList.remove('is-empty');
          result.style.setProperty('display', 'flex', 'important');
          if (ans) ans.classList.add('is-answered');
          const wcArea = pageEl.querySelector('.wc-area');
          if (wcArea) wcArea.classList.add('is-answered');
        }
        if (typeof window.syncLevelColumn === 'function') window.syncLevelColumn();
        before.result = edge(result);
        if (ans) ans.classList.remove('is-answered');
        const wcArea = pageEl.querySelector('.wc-area');
        if (wcArea) wcArea.classList.remove('is-answered');
        if (result) {
          result.classList.add('is-empty');
          result.style.display = '';
        }
        const typingBox = input && input.closest('.answer-typing-box, #area-word-choice-type, #area-block-type-mode');
        if (typingBox) typingBox.style.display = 'flex';
        if (input) input.style.display = 'block';
        if (submit) submit.style.display = 'flex';
        return before;
      }, { type, keyboard });
      const qEdge = edges.question;
      const edgeMiss = [];
      if (qEdge) {
        for (const key of ['input', 'ans', 'act', 'result']) {
          const edge = edges[key];
          if (!edge) continue;
          if (Math.abs(edge.left - qEdge.left) > 1 || Math.abs(edge.right - qEdge.right) > 1) {
            edgeMiss.push(`${key} ${edge.left}-${edge.right}`);
          }
        }
        const submitEdge = edges.submit;
        if (submitEdge && Math.abs(submitEdge.right - qEdge.right) > 1) edgeMiss.push(`submit right ${submitEdge.right}`);
        if (submitEdge && keyboard === 'open' && Math.abs(submitEdge.left - qEdge.left) > 1) edgeMiss.push(`submit left ${submitEdge.left}`);
        if (submitEdge && type.name === 'word_choice' && Math.abs(submitEdge.left - qEdge.left) > 1) edgeMiss.push(`submit left ${submitEdge.left}`);
      }
      results.push({ edges: address.name, keyboard, type: type.name, ...edges });
      if (edgeMiss.length) {
        failed = true;
        console.error('[FAIL] column edges', address.name, keyboard, type.name, qEdge, edgeMiss.join(', '), JSON.stringify(edges));
      } else {
        console.log('[OK] column edges', address.name, keyboard, type.name, JSON.stringify(edges));
      }
      if (keyboard === 'open' && address.name === 'address-top') {
        await page.evaluate(() => {
          document.documentElement.classList.add('is-keyboard-open');
          const vv = window.visualViewport;
          document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
          document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
          if (typeof window.syncLevelColumn === 'function') window.syncLevelColumn();
        });
        await page.screenshot({ path: path.join(artifactDir, `keyboard-${type.name}.png`) });
        await page.screenshot({ path: path.join(artifactDir, `align-${type.name}-open.png`) });
      }
      if (keyboard === 'closed' && address.name === 'address-top') {
        await page.screenshot({ path: path.join(artifactDir, `align-${type.name}-closed.png`) });
      }
    }
  }
}

await page.setViewportSize({ width: 375, height: 812 });

for (const type of types) {
  const closed = await page.evaluate((type) => {
    document.querySelectorAll('.step-page').forEach(el => {
      el.classList.remove('active');
      el.style.display = 'none';
    });
    const pageEl = document.getElementById(type.page);
    pageEl.classList.add('active');
    pageEl.style.display = 'block';
    document.body.dataset.answerMode = 'type';
    document.documentElement.classList.remove('is-keyboard-open');
    const input = document.querySelector(type.input);
    const box = input && input.closest('.answer-typing-box, #area-word-choice-type, #area-block-type-mode');
    if (box) box.style.display = 'flex';
    if (input) {
      input.style.display = 'block';
      input.disabled = false;
    }
    const submit = document.querySelector(type.submit);
    if (submit) submit.style.display = 'flex';
    if (type.page === 'step-quiz-word-choice') {
      pageEl.classList.add('wc-typed');
      const choices = document.getElementById('container-word-choices');
      if (choices) choices.style.display = 'none';
      const area = document.getElementById('area-word-choice-type');
      if (area) area.style.display = 'block';
    }
    if (type.page === 'step-quiz-blocks') {
      const click = document.getElementById('area-block-click-mode');
      const typed = document.getElementById('area-block-type-mode');
      if (click) click.style.display = 'none';
      if (typed) typed.style.display = 'block';
    }
    const q = document.querySelector(type.question);
    const qr = q.getBoundingClientRect();
    const ir = input.getBoundingClientRect();
    const qs = getComputedStyle(q);
    const is = getComputedStyle(input);
    return {
      q: { w: qr.width, h: qr.height, font: getComputedStyle(q.querySelector('.target-text') || q).fontSize },
      input: { w: ir.width, h: ir.height, font: is.fontSize }
    };
  }, type);

  await page.setViewportSize({ width: 375, height: 330 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => {
    document.documentElement.classList.add('is-keyboard-open');
    const vv = window.visualViewport;
    document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
    window.dispatchEvent(new Event('resize'));
  });

  const open = await page.evaluate((type) => {
    const input = document.querySelector(type.input);
    input.focus({ preventScroll: true });
    document.documentElement.classList.add('is-keyboard-open');
    const vv = window.visualViewport;
    document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
    const q = document.querySelector(type.question);
    const submit = document.querySelector(type.submit);
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, w: r.width, h: r.height, font: getComputedStyle(el).fontSize };
    };
    const fixed = [...document.querySelectorAll('body *')].filter(el => getComputedStyle(el).position === 'fixed' && getComputedStyle(el).display !== 'none').map(el => {
      const r = el.getBoundingClientRect();
      return { id: el.id || el.className, top: r.top, bottom: r.bottom };
    });
    return {
      question: { ...rect(q), font: getComputedStyle(q.querySelector('.target-text') || q).fontSize },
      input: rect(input),
      submit: rect(submit),
      active: document.activeElement && document.activeElement.id,
      fixed
    };
  }, type);

  await page.evaluate(() => {
    document.documentElement.classList.add('is-keyboard-open');
    const vv = window.visualViewport;
    document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
  });
  await page.screenshot({ path: path.join(artifactDir, `keyboard-${type.name}.png`) });

  const within = (r) => r.top >= -0.5 && r.bottom <= 330.5;
  const same = (a, b) => Math.abs(a - b) < 1.5;
  const row = {
    type: type.name,
    question: open.question,
    input: open.input,
    submit: open.submit,
    closedQuestion: closed.q,
    closedInput: closed.input,
    active: open.active
  };
  results.push(row);
  const checks = [
    [within(open.question), `${type.name} question within 0..330`],
    [within(open.input), `${type.name} input within 0..330`],
    [within(open.submit), `${type.name} submit within 0..330`],
    [same(open.question.w, closed.q.w) && ((type.name === 'word_shadow' || type.name === 'sentence_chat') || same(open.question.h, closed.q.h)) && open.question.font === closed.q.font, `${type.name} question size unchanged`],
    [same(open.input.h, closed.input.h) && open.input.font === closed.input.font, `${type.name} input size unchanged`],
    [open.fixed.every(f => f.top >= -1 && f.bottom <= 813), `${type.name} fixed elements within 0..812`],
    [open.active === type.input.slice(1), `${type.name} input focused`]
  ];
  for (const [ok, msg] of checks) {
    if (!ok) {
      failed = true;
      console.error('[FAIL]', msg, JSON.stringify(row));
    } else {
      console.log('[OK]', msg);
    }
  }

  await page.evaluate(() => document.documentElement.classList.remove('is-keyboard-open'));
  await page.setViewportSize({ width: 375, height: 812 });
}

await page.setViewportSize({ width: 375, height: 812 });
const buttonRows = [];
for (const keyboard of ['closed', 'open']) {
  const height = keyboard === 'open' ? 330 : 812;
  await page.setViewportSize({ width: 375, height });
  for (const type of types) {
    await showType(type);
    const measured = await page.evaluate(({ type, keyboard }) => {
      document.documentElement.classList.toggle('is-keyboard-open', keyboard === 'open');
      const vv = window.visualViewport;
      document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
      document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
      const submit = document.querySelector(type.submit);
      submit.style.display = 'flex';
      const record = document.querySelector('#' + type.page + ' .btn-record');
      const toggle = document.querySelector('#' + type.page + ' .act-toggle');
      const box = (el) => el ? Math.round(el.getBoundingClientRect().height) : null;
      return { submit: box(submit), toggle: box(toggle), record: box(record), submitWidth: submit.getBoundingClientRect().width };
    }, { type, keyboard });
    buttonRows.push({ type: type.name, keyboard, ...measured });
    const submitOk = measured.submit === 44 && measured.submitWidth >= 44;
    const toggleOk = measured.toggle == null || measured.toggle === 0 || measured.toggle === 44;
    if (!submitOk || !toggleOk) {
      failed = true;
      console.error('[FAIL] button height', type.name, keyboard, JSON.stringify(measured));
    } else {
      console.log('[OK] button height', type.name, keyboard, JSON.stringify(measured));
    }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.evaluate((keyboard) => {
      document.documentElement.classList.toggle('is-keyboard-open', keyboard === 'open');
      const vv = window.visualViewport;
      document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
      document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
    }, keyboard);
    await page.screenshot({ path: path.join(artifactDir, `buttons-${type.name}-${keyboard}.png`) });
  }
}
await page.evaluate(() => {
  document.querySelectorAll('.step-page').forEach(el => { el.classList.remove('active'); el.style.display = 'none'; });
  const list = document.getElementById('step-word-list');
  if (list) { list.classList.add('active'); list.style.display = 'flex'; }
});
const entry = await page.evaluate(() => {
  const start = document.querySelector('#step-word-list .ld-start-btn');
  const cards = document.querySelector('#step-word-list .ld-cards-btn');
  return {
    start: start ? Math.round(start.getBoundingClientRect().height) : null,
    cards: cards ? Math.round(cards.getBoundingClientRect().height) : null
  };
});
buttonRows.push({ type: 'level_entry', ...entry });
if (entry.start !== 44 || entry.cards !== 44) {
  failed = true;
  console.error('[FAIL] level entry button height', JSON.stringify(entry));
} else {
  console.log('[OK] level entry button height', JSON.stringify(entry));
}
await page.screenshot({ path: path.join(artifactDir, 'buttons-level-entry.png') });
await page.screenshot({ path: path.join(artifactDir, 'align-level-entry.png') });
for (const height of [812, 762, 330, 280]) {
  await page.setViewportSize({ width: 375, height });
  const entryEdges = await page.evaluate((height) => {
    document.documentElement.classList.toggle('is-keyboard-open', height <= 330);
    const vv = window.visualViewport;
    document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
    document.querySelectorAll('.step-page').forEach(el => { el.classList.remove('active'); el.style.display = 'none'; });
    const list = document.getElementById('step-word-list');
    list.classList.add('active');
    list.style.display = 'flex';
    const wordList = document.getElementById('ld-word-list');
    if (wordList && !wordList.querySelector('.ld-word-row')) {
      wordList.innerHTML = '<div class="ld-word-row"><div class="ld-w-main">測試</div></div>';
    }
    if (typeof window.syncLevelColumn === 'function') window.syncLevelColumn();
    const edge = (el) => {
      const r = el.getBoundingClientRect();
      return { left: +r.left.toFixed(1), right: +r.right.toFixed(1) };
    };
    return {
      row: edge(list.querySelector('.ld-word-row')),
      bar: edge(list.querySelector('.ld-list-bar')),
      start: edge(list.querySelector('.ld-start-btn'))
    };
  }, height);
  const aligned = Math.abs(entryEdges.bar.left - entryEdges.row.left) <= 1
    && Math.abs(entryEdges.bar.right - entryEdges.row.right) <= 1
    && Math.abs(entryEdges.start.right - entryEdges.row.right) <= 1;
  if (!aligned) {
    failed = true;
    console.error('[FAIL] level entry column edges', height, JSON.stringify(entryEdges));
  } else {
    console.log('[OK] level entry column edges', height, JSON.stringify(entryEdges));
  }
}
await page.evaluate(() => {
  document.body.dataset.answerMode = 'voice';
  document.documentElement.classList.remove('is-keyboard-open');
  document.querySelectorAll('.step-page').forEach(el => { el.classList.remove('active'); el.style.display = 'none'; });
  const pageEl = document.getElementById('step-quiz-shadow');
  pageEl.classList.add('active');
  pageEl.style.display = 'block';
  const mic = pageEl.querySelector('.ans-mic');
  if (mic) mic.style.display = 'flex';
  const record = pageEl.querySelector('.btn-record');
  if (record) record.style.display = 'inline-flex';
});
const recordH = await page.evaluate(() => {
  const record = document.querySelector('#step-quiz-shadow .ans-mic .btn-record');
  return record ? Math.round(record.getBoundingClientRect().height) : null;
});
buttonRows.push({ type: 'record', record: recordH });
if (recordH !== 56) {
  failed = true;
  console.error('[FAIL] record button height', recordH);
} else {
  console.log('[OK] record button height', recordH);
}
results.push({ buttons: buttonRows });

await page.setViewportSize({ width: 375, height: 812 });
for (const type of types) {
  await showType(type);
  const focusCheck = await page.evaluate((type) => {
    answerInputMode = 'type';
    document.body.dataset.answerMode = 'type';
    const input = document.querySelector(type.input);
    input.focus({ preventScroll: true });
    const pageEl = document.getElementById(type.page);
    const score = pageEl.querySelector('.score-badge');
    if (score) score.textContent = '答對';
    const box = pageEl.querySelector('.result-box');
    if (box && typeof syncResultBox === 'function') syncResultBox(box);
    if (typeof lockTypingAfterAnswer === 'function') lockTypingAfterAnswer();
    if (typeof keepTypingFocus === 'function') keepTypingFocus();
    const afterSubmit = document.activeElement === input && getComputedStyle(input).display !== 'none' && input.getClientRects().length > 0;
    if (typeof prepareTypingBoxForNext === 'function') prepareTypingBoxForNext();
    if (typeof clearTypingInputKeepFocus === 'function') clearTypingInputKeepFocus();
    const afterNext = document.activeElement === input && input.getClientRects().length > 0;
    return { afterSubmit, afterNext, active: document.activeElement && (document.activeElement.id || document.activeElement.tagName) };
  }, type);
  if (!focusCheck.afterSubmit || !focusCheck.afterNext) {
    failed = true;
    console.error('[FAIL] typing focus', type.name, JSON.stringify(focusCheck));
  } else {
    console.log('[OK] typing focus', type.name);
  }
  await page.screenshot({ path: path.join(artifactDir, `focus-${type.name}.png`) });
}

const micPages = [
  { name: 'shadow', page: 'step-quiz-shadow' },
  { name: 'word_shadow', page: 'step-quiz-word-shadow' },
  { name: 'sentence_chat', page: 'step-quiz-sentence-chat' }
];
const micRows = [];
await page.setViewportSize({ width: 375, height: 812 });
for (const type of micPages) {
  const closed = await page.evaluate((type) => {
    document.body.dataset.answerMode = 'voice';
    document.documentElement.classList.remove('is-keyboard-open');
    document.querySelectorAll('.step-page').forEach(el => { el.classList.remove('active'); el.style.display = 'none'; });
    const pageEl = document.getElementById(type.page);
    pageEl.classList.add('active');
    pageEl.style.display = 'block';
    pageEl.querySelectorAll('.ans-row, .act-row, .sl-card').forEach(el => el.classList.remove('is-answered'));
    const mic = pageEl.querySelector('.ans-mic');
    if (mic) mic.style.display = 'flex';
    const record = pageEl.querySelector('.btn-record');
    const reset = pageEl.querySelector('.btn-mic-reset');
    if (record) record.style.display = 'inline-flex';
    if (reset) reset.style.display = 'inline-flex';
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, display: getComputedStyle(el).display };
    };
    return {
      record: box(record),
      reset: box(reset),
      mic: box(mic),
      question: box(pageEl.querySelector('.sl-card')),
      input: box(pageEl.querySelector('.ans-row'))
    };
  }, type);

  await page.setViewportSize({ width: 375, height: 330 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const open = await page.evaluate((type) => {
    document.documentElement.classList.add('is-keyboard-open');
    const vv = window.visualViewport;
    document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
    document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
    const pageEl = document.getElementById(type.page);
    const record = pageEl.querySelector('.btn-record');
    const reset = pageEl.querySelector('.btn-mic-reset');
    const mic = pageEl.querySelector('.ans-mic');
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, display: getComputedStyle(el).display };
    };
    return {
      record: box(record),
      reset: box(reset),
      mic: box(mic),
      question: box(pageEl.querySelector('.sl-card')),
      input: box(pageEl.querySelector('.ans-row'))
    };
  }, type);
  await page.screenshot({ path: path.join(artifactDir, `mic-keyboard-open-${type.name}.png`) });

  await page.evaluate(() => document.documentElement.classList.remove('is-keyboard-open'));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const restored = await page.evaluate((type) => {
    document.body.dataset.answerMode = 'voice';
    document.documentElement.classList.remove('is-keyboard-open');
    const pageEl = document.getElementById(type.page);
    pageEl.querySelectorAll('.ans-row, .act-row, .sl-card').forEach(el => el.classList.remove('is-answered'));
    const record = pageEl.querySelector('.btn-record');
    const reset = pageEl.querySelector('.btn-mic-reset');
    const mic = pageEl.querySelector('.ans-mic');
    if (mic) mic.style.display = 'flex';
    if (record) record.style.display = 'inline-flex';
    if (reset) reset.style.display = 'inline-flex';
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, w: r.width, h: r.height, display: getComputedStyle(el).display };
    };
    return { record: box(record), reset: box(reset), mic: box(mic) };
  }, type);
  await page.screenshot({ path: path.join(artifactDir, `mic-keyboard-closed-${type.name}.png`) });

  const sameRect = (a, b) => Math.abs(a.x - b.x) < 0.6 && Math.abs(a.y - b.y) < 0.6 && Math.abs(a.w - b.w) < 0.6 && Math.abs(a.h - b.h) < 0.6;
  const zero = (r) => r.w === 0 && r.h === 0 && r.display === 'none';
  const movedUp = open.question.y < closed.question.y - 0.5 && open.input.y < closed.input.y - 0.5;
  const row = { type: type.name, closed, open, restored, movedUp };
  micRows.push(row);
  const checks = [
    [zero(open.record) && zero(open.reset), `${type.name} keyboard-open record/reset 0x0`],
    [open.mic.w === 0 && open.mic.h === 0, `${type.name} keyboard-open mic row collapsed`],
    [movedUp, `${type.name} question and input moved up`],
    [sameRect(restored.record, closed.record), `${type.name} record restored`],
    [sameRect(restored.reset, closed.reset), `${type.name} reset restored`],
    [closed.record.w === 56 && closed.record.h === 56, `${type.name} closed record 56x56`],
    [closed.reset.w === 36 && closed.reset.h === 36, `${type.name} closed reset 36x36`]
  ];
  for (const [ok, msg] of checks) {
    if (!ok) {
      failed = true;
      console.error('[FAIL]', msg, JSON.stringify(row));
    } else {
      console.log('[OK]', msg, JSON.stringify({
        openRecord: open.record, openReset: open.reset,
        closedRecord: closed.record, closedReset: closed.reset,
        restoredRecord: restored.record, restoredReset: restored.reset,
        questionY: { closed: closed.question.y, open: open.question.y },
        inputY: { closed: closed.input.y, open: open.input.y }
      }));
    }
  }
}
results.push({ mic: micRows });

fs.writeFileSync(path.join(artifactDir, 'keyboard-layout-metrics.json'), JSON.stringify(results, null, 2));
await browser.close();
server.close();
if (failed) process.exit(1);
console.log('PASSED typing keyboard layout');
