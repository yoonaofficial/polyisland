#!/usr/bin/env node
/*
 * check-project.mjs — 不需要安裝套件的專案檢查工具
 *
 * 用法：在專案根目錄執行 `node tools/check-project.mjs`
 * 檢查：JS 語法、index.html 腳本引用、延遲載入清單、HTML onclick 入口、首屏/延遲大小。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const optionalFiles = new Set([
  'js/firebase-config.js',
  'js/alphabet-trace-data.js'
]);

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function rel(file) {
  return path.relative(root, file).split(path.sep).join('/');
}

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

let failures = 0;
let warnings = 0;

const jsFiles = walk(path.join(root, 'js')).filter(file => file.endsWith('.js')).sort();
console.log(`JS files: ${jsFiles.length}`);

for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    failures++;
    console.error(`\n[FAIL] Syntax: ${rel(file)}`);
    console.error(result.stderr.trim());
  }
}
if (!failures) console.log('[OK] JS syntax');

const indexHtml = read(path.join(root, 'index.html'));
const scriptSrcs = [...indexHtml.matchAll(/<script\s+src="([^"]+)"/g)].map(match => match[1]);
const localInitialScripts = scriptSrcs.filter(src => !/^https?:\/\//.test(src));

function checkReference(src, sourceLabel) {
  const full = path.join(root, src);
  if (fs.existsSync(full)) return true;
  if (optionalFiles.has(src)) {
    warnings++;
    console.warn(`[WARN] Missing original project file: ${src} (${sourceLabel})`);
    return false;
  }
  failures++;
  console.error(`[FAIL] Missing referenced file: ${src} (${sourceLabel})`);
  return false;
}

localInitialScripts.forEach(src => checkReference(src, 'index.html'));

const performanceJs = read(path.join(root, 'js/core/01-performance.js'));
const lazySrcs = [...performanceJs.matchAll(/'(js\/[^']+\.js)'/g)].map(match => match[1]);
[...new Set(lazySrcs)].forEach(src => checkReference(src, 'FEATURE_MODULES'));

const functionLocations = new Map();
for (const file of jsFiles) {
  const text = read(file);
  const matches = text.matchAll(/^\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm);
  for (const match of matches) {
    const name = match[1];
    if (!functionLocations.has(name)) functionLocations.set(name, []);
    functionLocations.get(name).push(rel(file));
  }
  // 延遲載入前的 stub 是 var function，也算入口存在。
  const varMatches = text.matchAll(/^\s*var\s+([A-Za-z_$][\w$]*)\s*=\s*function\b/gm);
  for (const match of varMatches) {
    const name = match[1];
    if (!functionLocations.has(name)) functionLocations.set(name, []);
    functionLocations.get(name).push(`${rel(file)} (stub)`);
  }
}

const inlineHandlers = [...indexHtml.matchAll(/\bon\w+="([^"]*)"/g)]
  .flatMap(match => [...match[1].matchAll(/([A-Za-z_$][\w$]*)\s*\(/g)].map(call => call[1]))
  .filter(name => !['event', 'if', 'preventDefault', 'stopPropagation'].includes(name));
const uniqueHandlers = [...new Set(inlineHandlers)].sort();
const missingHandlers = uniqueHandlers.filter(name => !functionLocations.has(name));
if (missingHandlers.length) {
  failures++;
  console.error(`[FAIL] HTML handlers without function definition: ${missingHandlers.join(', ')}`);
} else {
  console.log(`[OK] HTML inline handlers: ${uniqueHandlers.length}`);
}

const duplicates = [...functionLocations.entries()].filter(([, locations]) => locations.length > 1);
const expectedDuplicates = new Set([
  'playSfx',
  'stopSpeechRecognition',
  'revokeUserAudioUrl',
  'refreshPeekCards',
  'openFlashcardStagePicker',
  'ladderLessonKey', // 首屏輕量版與 ladder.js 完整版
  'ladderRenderSettlement',
  'ladderSupportNow',
  'ladderAuthorizePeek',
  'ladderAbort',
  'updateDisplay' // 兩個計時器函式內部的巢狀 helper，不是全域重複宣告
]);
const unexpectedDuplicates = duplicates.filter(([name]) => !expectedDuplicates.has(name));
if (unexpectedDuplicates.length) {
  warnings++;
  console.warn('[WARN] Duplicate function declarations:');
  unexpectedDuplicates.forEach(([name, locations]) => console.warn(`  ${name}: ${locations.join(', ')}`));
} else {
  console.log('[OK] No unexpected duplicate function declarations');
}

function totalSize(files) {
  return files.reduce((sum, src) => {
    const full = path.join(root, src);
    return sum + (fs.existsSync(full) ? fs.statSync(full).size : 0);
  }, 0);
}

const initialSize = totalSize(localInitialScripts);
const lazyUnique = [...new Set(lazySrcs)];
const lazySize = totalSize(lazyUnique);
console.log(`Initial local JS: ${(initialSize / 1024).toFixed(1)} KB (${localInitialScripts.length} files, excluding missing optional files)`);
console.log(`Lazy local JS: ${(lazySize / 1024).toFixed(1)} KB (${lazyUnique.length} files, excluding missing optional files)`);

if (failures) {
  console.error(`\nFAILED: ${failures} failure(s), ${warnings} warning(s)`);
  process.exit(1);
}
console.log(`\nPASSED with ${warnings} warning(s)`);
