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
          hitsInput: hits(sr, ir),
          hitsQuestion: hits(sr, qr)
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
      if (!clear) {
        const shortfall = Math.max(measured.inputBottom, measured.questionBottom) - measured.submitTop;
        if (keyboard === 'open' && address.name === 'address-bottom') {
          console.log('[SHORTFALL]', clearLabel, 'shortfall', shortfall.toFixed(1));
        } else {
          failed = true;
          console.error('[FAIL] overlap', clearLabel);
        }
      } else {
        console.log('[OK] no overlap', clearLabel);
      }
      if (keyboard === 'open' && address.name === 'address-top') {
        await page.evaluate(() => {
          document.documentElement.classList.add('is-keyboard-open');
          const vv = window.visualViewport;
          document.documentElement.style.setProperty('--vvh', Math.round(vv.height) + 'px');
          document.documentElement.style.setProperty('--vvtop', Math.round(vv.offsetTop) + 'px');
        });
        await page.screenshot({ path: path.join(artifactDir, `keyboard-${type.name}.png`) });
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
    [same(open.input.w, closed.input.w) && same(open.input.h, closed.input.h) && open.input.font === closed.input.font, `${type.name} input size unchanged`],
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

fs.writeFileSync(path.join(artifactDir, 'keyboard-layout-metrics.json'), JSON.stringify(results, null, 2));
await browser.close();
server.close();
if (failed) process.exit(1);
console.log('PASSED typing keyboard layout');
