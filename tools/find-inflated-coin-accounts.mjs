#!/usr/bin/env node
/*
 * 只讀盤點：找出「金幣經濟 V2 之後才建立、卻可能已被 ×10 放大」的帳號。
 *
 * 這支腳本不會寫入任何正式資料。預設只印出查詢條件與判讀方式。
 * 若要實際列出帳號，請在可信任的管理環境設定：
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json
 *   FIREBASE_PROJECT_ID=koreangame-b33a0
 * 並自行安裝 firebase-admin 後執行：
 *   node tools/find-inflated-coin-accounts.mjs --scan
 *
 * 判讀原則（需人工覆核，不可直接改餘額）：
 * 1. Firebase Auth creationTime >= 2026-12-20T00:03:18+08:00
 * 2. users/{uid}.coinEconomyV2 已存在（代表登入時跑過舊遷移）
 * 3. coins 為 10 的倍數，且 coins/10 落在改版後新帳號常見區間
 *    （例如首次登入後約 200，或再加幾次過關／任務獎勵）
 * 4. 對照該帳號的 modeScores、dailyTasks、checkInHistory，估算合理收入；
 *    若目前 coins 接近「合理收入 × 10」，就列為疑似被放大。
 */
import { createRequire } from 'node:module';

const CUTOVER_MS = Date.parse('2026-12-20T00:03:18+08:00');
const SCAN = process.argv.includes('--scan');

function explain() {
  console.log(`金幣 V2 切換時間：2026-12-20 00:03:18 +08:00（${new Date(CUTOVER_MS).toISOString()}）

建議查詢（Firestore / Admin SDK，只讀）：

  users 集合中同時符合：
    - coinEconomyV2 == 1
    - createdAt 不存在，或 createdAt >= ${CUTOVER_MS}
    - coins 為數字

  再以 Auth 使用者建立時間過濾：
    - metadata.creationTime >= 2026-12-20T00:03:18+08:00

疑似被放大的特徵：
    - 帳號建立於改版後
    - 曾經在「尚未寫入 coinEconomyV2」的狀態下賺到金幣並再次登入
    - 目前 coins 約為合理餘額的 10 倍（常見：200 → 2000）

請勿用這支腳本自動改 coins。是否回補、如何回補由擁有者決定。
既有 starBadges / shields / badgeAwardedLessons 欄位可忽略，不必刪除。
`);
}

async function scan() {
  const require = createRequire(import.meta.url);
  let admin;
  try {
    admin = require('firebase-admin');
  } catch (e) {
    console.error('尚未安裝 firebase-admin。這支腳本預設只提供查詢說明，不會改資料。');
    console.error('若要掃描，請在管理環境安裝 firebase-admin 後加上 --scan。');
    process.exit(1);
  }
  if (!process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    console.error('缺少 GOOGLE_APPLICATION_CREDENTIALS，已停止。不會改任何正式資料。');
    process.exit(1);
  }
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: process.env.FIREBASE_PROJECT_ID || undefined
    });
  }
  const db = admin.firestore();
  const auth = admin.auth();
  const snap = await db.collection('users').get();
  const rows = [];
  for (const doc of snap.docs) {
    const data = doc.data() || {};
    let createdMs = null;
    if (typeof data.createdAt === 'number') createdMs = data.createdAt;
    else if (data.createdAt && typeof data.createdAt.toMillis === 'function') createdMs = data.createdAt.toMillis();
    if (createdMs == null) {
      try {
        const user = await auth.getUser(doc.id);
        createdMs = Date.parse(user.metadata.creationTime);
      } catch (e) {
        createdMs = null;
      }
    }
    if (createdMs == null || createdMs < CUTOVER_MS) continue;
    const coins = Number(data.coins);
    if (!Number.isFinite(coins)) continue;
    const migrated = !!data.coinEconomyV2;
    const maybeInflated = migrated && coins >= 1000 && coins % 10 === 0;
    rows.push({
      uid: doc.id,
      email: data.email || '',
      createdAt: new Date(createdMs).toISOString(),
      coins,
      coinsDiv10: coins / 10,
      coinEconomyV2: data.coinEconomyV2 || 0,
      maybeInflated
    });
  }
  rows.sort((a, b) => Number(b.maybeInflated) - Number(a.maybeInflated) || b.coins - a.coins);
  console.log(JSON.stringify({ cutover: new Date(CUTOVER_MS).toISOString(), count: rows.length, rows }, null, 2));
}

explain();
if (SCAN) {
  scan().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
