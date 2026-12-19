# 架構與修改地圖

這份文件是給接手工程師與 AI 的「先看這裡」。目的是只讀相關檔案，不必每次把整個專案塞進上下文。

## 1. 載入順序

### 首屏載入

`index.html` 最下方依序載入：

1. Firebase SDK
2. `js/firebase-config.js`（本包已包含使用者提供的版本）
3. `js/core/00-state-config.js`
4. `js/core/01-performance.js`
5. `js/core/02-utils.js`
6. `js/services/api-data.js`
7. `js/features/progress-rewards.js`
8. `js/features/roadmap-navigation.js`
9. `js/features/profile-leaderboard.js`
10. `js/features/settlement.js`
11. `js/app/challenge-flow.js`
12. `js/app/bootstrap-idle.js`
13. `js/services/auth-account.js`

不要任意調換。特別是 `auth-account.js` 放在最後，因為登入狀態 callback 會用到地圖、進度與關卡流程函式。

### 延遲載入

延遲模組清單在 `js/core/01-performance.js` 的 `FEATURE_MODULES`：

| 功能 | 載入內容 |
|---|---|
| shared | audio + speech-recognition + answer-layout |
| grammar | shared + grammar |
| trace | shared + alphabet-trace-data + trace |
| ladder | ladder |
| word | shared + ladder + word |
| sentence | shared + ladder + sentence-quiz |
| dialogue | shared + dialogue |
| flashcard | audio + flashcard |
| traceData | alphabet-trace-data |

觸發方式：

- 手指/滑鼠碰到地圖節點或底部入口時預載。
- 點節點開啟模式選擇時預載。
- 確認進入前 `await ensureFeature(...)`，載入失敗不扣金幣。
- 進入地圖後，瀏覽器空閒時預載 shared；省流量模式不預載。

## 2. 模組責任

| 檔案 | 負責 | 常改入口 |
|---|---|---|
| `js/core/00-state-config.js` | API 網址、全域狀態、玩法說明 | `API_URLS`、`currentConfig`、`GUIDE_DETAILS_MAP` |
| `js/core/01-performance.js` | DOM 快取、rAF 合併、題庫索引、延遲載入 | `FEATURE_MODULES`、`rebuildDataIndexes`、`ensureFeature` |
| `js/core/02-utils.js` | 語言/文字處理、格式化 | `getItemField`、`calculateStars`、`getWordTranslation` |
| `js/services/api-data.js` | GAS API、題庫快取、背景更新 | `autoLoadCategoryData`、`forceClearAndSync` |
| `js/services/auth-account.js` | 登入、白名單、帳號同步 | `verifyAndSyncUser`、`renderUserInfo` |
| `js/services/audio.js` | 題目音檔、TTS、音效 | `playAudioOrTTS`、`speakTTS`、`playSfx` |
| `js/services/speech-recognition.js` | 麥克風、辨識、錄音、評分 | `toggleRecording`、`evaluateUserSpeech` |
| `js/features/progress-rewards.js` | 有效時間、成績、XP/金幣、每日任務 | `XP_*`、`COIN_*`、`DAILY_TASKS` |
| `js/features/roadmap-navigation.js` | 地圖、程度/階段、Modal、畫面切換 | `renderAllLessonsForLevel`、`goToStep` |
| `js/features/profile-leaderboard.js` | 個人頁、排行榜、好友、日曆 | `loadLeaderboardData`、`renderStreakCalendar` |
| `js/features/settlement.js` | 結算視窗、煙火 | `launchSettlementModal` |
| `js/features/ladder.js` | 單字列表、路線、熱身、三階排程、提示點、Boss、進度存檔 | `ladderHandleEntry`、`ladderBegin`、`ladderPickNext` |
| `js/features/answer-layout.js` | 語音/打字版面、字體縮放、結果區 | `fitSlotText`、`applyAnswerModeUI` |
| `js/features/flashcard.js` | 3D 單字卡 | `openFlashcardStagePicker` |
| `js/features/grammar.js` | 語法教室與測驗 | `startGrammarChallenge` |
| `js/features/trace.js` | 字母臨摹 Canvas | `startTraceChallenge` |
| `js/features/word.js` | 單字跟讀/選擇 | `startWordChallenge` |
| `js/features/sentence-quiz.js` | 句子跟讀/字塊重組 | `startMainQuiz` |
| `js/features/dialogue.js` | 對話挑戰 | `startSentenceChatChallenge` |
| `js/app/challenge-flow.js` | 關卡入口、計時、完成結算 | `promptSelectModeType`、`selectLessonAndMode`、`finishCurrentChallenge` |
| `js/app/bootstrap-idle.js` | 啟動、閒置、離開畫面 | `handleIdleTimeout`、`resumeFromIdle` |

## 3. 資料流

```text
登入 / 按進入遊戲 / 切換語言
        ↓
api-data.autoLoadCategoryData()
        ↓
有快取：先用快取畫地圖，背景抓新資料
無快取：等五支 GAS API 回來
        ↓
applyCategoryData() 寫入 rawShadowData / rawBlocksData / globalGrammarData / rawDialogueData / rawWordData
        ↓
core/01-performance.rebuildDataIndexes()
        ↓
roadmap-navigation.renderAllLessonsForLevel() 用索引畫地圖
        ↓
challenge-flow.promptSelectModeType() 預載模式
        ↓
支援題型先載入 ladder.js → 單字列表/路線選擇；?ladder=0 或 ID 不合格回舊三模式
        ↓
ladderChooseRoute() / confirmLaunchMode() 確認模組載入後才扣金幣
        ↓
selectLessonAndMode() 啟動對應 features/*.js
        ↓
finishCurrentChallenge() / finishGrammarTask() 結算
        ↓
progress-rewards 寫成績、XP、金幣、每日任務
        ↓
settlement.launchSettlementModal() 顯示結果
```

## 4. 題庫索引怎麼用

不要在新功能裡再寫 `rawWordData.filter(...)` 掃全部資料。優先用：

```js
getIndexedItems('word', currentConfig.level, currentConfig.unit_id, currentConfig.lesson)
getIndexedItems('shadow', level, unitId, lesson)
getIndexedItems('blocks', level, unitId, lesson)
getIndexedItems('grammar', level, unitId, lesson)
getIndexedItems('dialogue', level, unitId, lesson)
getLevelUnits(level)
getUnitLessons(level, unitId)
hasIndexedMode('shadow', level, unitId, lesson)
findGrammarItem(level, unitId, lesson)
```

索引在題庫載入/背景更新後由 `rebuildDataIndexes()` 重建。新增資料集時，要同步改：

1. `00-state-config.js` 的全域陣列
2. `api-data.js` 的抓取與快取
3. `01-performance.js` 的索引與 availability
4. 地圖或模式入口

## 5. 改功能時先去哪

| 想改什麼 | 先開 |
|---|---|
| 地圖節點順序、顏色、星星、階段大門 | `roadmap-navigation.js` |
| 模式選擇視窗、入場費流程、計時器 | `challenge-flow.js` + `progress-rewards.js` |
| XP/金幣數字、每日任務 | `progress-rewards.js` 上半部常數 |
| 題目載入慢、快取、API action | `api-data.js` |
| 登入、白名單、暱稱、課程開通 | `auth-account.js` |
| 排行榜、好友、連續天數日曆 | `profile-leaderboard.js` |
| 結算畫面、煙火 | `settlement.js` |
| 麥克風、辨識結果、評分門檻 | `speech-recognition.js` |
| 題目音檔、TTS 聲音、音效音量 | `audio.js` |
| 字太長被裁切、結果區顯示、打字模式 | `answer-layout.js` |
| 三階、熱身、Boss、提示點、單字列表/路線 | `ladder.js`（數字先改 `LADDER_*` 常數） |
| 單一玩法規則 | 對應 `features/*.js` |
| 全域狀態或 API 網址 | `00-state-config.js` |

## 6. 新增學習模式的步驟

1. 在 `js/features/` 新增模式檔案，入口函式命名為 `startXxxChallenge()`。
2. 在 `js/core/01-performance.js` 的 `FEATURE_MODULES` 登記延遲載入檔案。
3. 在 `featureForMode()` 把 mode 對應到新功能。
4. 在 `js/app/challenge-flow.js` 的 `selectLessonAndMode()` 接入口。
5. 若地圖要顯示新節點，在 `rebuildDataIndexes()` 加 availability，並在 `renderCandyRoadmap()` 加 task。
6. 若需要新題庫資料集，依第 4 節同步改 API 與索引。
7. 執行 `node tools/check-project.mjs`。

## 7. 目前刻意保留的舊設計

- 仍是全域函式 + inline `onclick`，不是 ES modules。這是為了不一次大改 HTML 與既有流程。
- `index.html` 仍包含所有畫面 DOM；目前只延遲 JS，不拆 HTML template。若之後要再瘦首屏，可再評估把模式畫面拆成 template，但那會牽涉大量 ID 與事件綁定，應獨立做。
- Firebase compat SDK 與 `firebase-config.js` 仍在首屏，因為登入狀態與雲端進度是入口流程。

## 8. 找不到程式碼或怕改漏時

先用下面順序找，不要一開始就把全部 JS 讀完：

1. 看本文件第 5 節「改功能時先去哪」，先開最相關的 1–2 個檔案。
2. 知道函式名稱時，在 `docs/FUNCTION_INDEX.md` 搜尋函式名稱，會直接顯示檔案與行號。
3. 不知道函式名稱時，在 VS Code 用 `Ctrl+Shift+F`（Mac：`Cmd+Shift+F`）搜尋畫面文字、按鈕文字、元素 id 或中文提示；GitHub 網頁也可以用 repository 內的 Code search。
4. 找到入口函式後，再搜尋「這個函式被誰呼叫」與「它呼叫了誰」，只追相關流程。

常見跨檔案修改：

| 修改情境 | 通常要一起檢查 |
|---|---|
| 答對給多少金幣/XP | `progress-rewards.js`、`challenge-flow.js`、`settlement.js` |
| 語音評分門檻或星級 | `speech-recognition.js`、`02-utils.js`、`progress-rewards.js` |
| 地圖新增一種關卡 | `roadmap-navigation.js`、`01-performance.js`、`challenge-flow.js`、對應 `features/*.js` |
| Ladder 星級/進度環不更新 | `ladder.js` 存檔、`roadmap-navigation.js`、`challenge-flow.js` 結算 |
| 新增題庫欄位或資料集 | `00-state-config.js`、`api-data.js`、`01-performance.js`、使用該資料的模式檔 |
| 登入後進度或課程權限 | `auth-account.js`、`progress-rewards.js`、`roadmap-navigation.js` |

改完後至少檢查：

1. 執行 `node tools/check-project.mjs`。
2. 搜尋被改的函式名稱，確認呼叫端參數沒有漏改。
3. 若新增模式，確認已登記 `FEATURE_MODULES`、`featureForMode()` 與 `selectLessonAndMode()`。
4. 若改地圖完成狀態或星級，確認有呼叫 `bumpRoadmapVersion()` 或既有存檔流程會觸發。
5. 實機走一次：進入地圖 → 進入模式 → 完成或離開 → 回地圖看星級/進度。
