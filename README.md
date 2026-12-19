# 優娜多語大冒險 — Ladder 效能優化版

這是把新版單檔 `index__5.html`（含單字列表、路線選擇、熱身、三階 Ladder、Boss、結算與地圖進度環）套用效能優化後，再依功能拆檔的版本，目標是：

1. 首屏只載入地圖、帳號、進度需要的程式。
2. 語音與各學習模式在使用者要進入時才延遲載入。
3. 地圖與題目查詢改用索引，不再每次掃描全部題庫。
4. 其他工程師或 AI 接手時，可以先看文件與函式索引，只開相關檔案，不必讀完整專案。

## 上傳 GitHub 前注意

本包已包含你提供的 `js/firebase-config.js`，解壓後把**資料夾內容**上傳到 repository 根目錄，讓 `index.html` 在最外層。

`js/alphabet-trace-data.js` 沒有在這次上傳檔裡，本包不放假資料，避免覆蓋你 GitHub 上原本的檔案。請保留原本 repository 的這個檔案；若是全新 repository，請把原專案的它放到 `js/alphabet-trace-data.js`。沒有它時只有 0A 字母臨摹無法載入。

圖片沿用原路徑；若原專案有，請保留或放回：

```text
images/avatar.png
images/quit.png
```

答對/答錯/過關/沒過關音效已內嵌在 `js/services/audio.js`，不需要 `audio/*.mp3`。

## 資料夾怎麼看

```text
index.html                         主網頁與首屏載入順序
css/style.css                      全部樣式；效能覆寫在檔案最後一段
js/core/                           狀態、效能基礎、共用工具
js/services/                       API、登入、音訊、語音辨識
js/features/                       地圖、個人頁、進度與各學習模式
js/app/                            關卡流程與程式啟動/閒置處理
docs/ARCHITECTURE.md               模組地圖、資料流、改功能要去哪
docs/PERFORMANCE.md                本次優化內容與後續量測方式
docs/SECURITY.md                   金鑰、GitHub 與 Firebase 安全防護
docs/FUNCTION_INDEX.md             函式 → 檔案索引，可直接搜尋
tools/check-project.mjs            語法、引用、onclick 入口檢查
```

## 工程師快速入口

- 改地圖、階段、關卡節點：`js/features/roadmap-navigation.js`
- 改模式選擇、扣金幣後進入、完成結算流程：`js/app/challenge-flow.js`
- 改 XP、金幣、每日任務、有效學習時間：`js/features/progress-rewards.js`
- 改題庫 API、快取、背景更新：`js/services/api-data.js`
- 改題目索引或延遲載入清單：`js/core/01-performance.js`
- 改語音辨識/評分：`js/services/speech-recognition.js`
- 改作答版面、字體縮放、打字/語音切換：`js/features/answer-layout.js`
- 改單一玩法：到 `js/features/` 找同名檔案，例如 `grammar.js`、`word.js`、`trace.js`
- 改三階 Ladder、熱身、Boss、提示點、單字列表/路線選擇：`js/features/ladder.js`

## 檢查專案

在專案根目錄執行：

```bash
node tools/check-project.mjs
```

它會檢查 JS 語法、`index.html` 與延遲載入清單的檔案引用、HTML `onclick` 是否找得到對應函式，並列出首屏/延遲載入大小。缺少原專案的 `alphabet-trace-data.js` 時會顯示警告，不會假裝通過。

## 重要約定

- 目前仍使用一般 `<script>` 與全域函式，保留原本 `onclick="..."` 寫法，避免大改 HTML。
- 首屏腳本順序在 `index.html` 最下方，不要任意調換。
- 延遲模組清單在 `js/core/01-performance.js` 的 `FEATURE_MODULES`；新增模式時先登記，再到 `js/app/challenge-flow.js` 接入口。
- 不要把新模式直接加回 `index.html` 首屏，否則延遲載入效果會消失。
