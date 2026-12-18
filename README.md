# 優娜多語大冒險 — 效能優化版

這是從上一版「15 個 JS 模組拆分版」再整理出的版本，目標是：

1. 首屏只載入地圖、帳號、進度需要的程式。
2. 語音與各學習模式在使用者要進入時才延遲載入。
3. 地圖與題目查詢改用索引，不再每次掃描全部題庫。
4. 其他工程師或 AI 接手時，可以先看文件與函式索引，只開相關檔案，不必讀完整專案。

## 先放回原專案檔案

上傳給 Muse 的原始 HTML 只引用了下面兩個檔案，內容不在上傳檔裡。請把你原本專案的檔案放到對應位置：

```text
js/firebase-config.js
js/alphabet-trace-data.js
```

另外，音效與圖片也沿用原專案路徑；若原專案有這些資料夾，請一併放回：

```text
audio/correct.mp3
audio/warning.mp3
audio/win.mp3
audio/lost.mp3
images/avatar.png
images/quit.png
```

沒有 `firebase-config.js` 時，登入與雲端進度無法運作；沒有 `alphabet-trace-data.js` 時，0A 字母臨摹無法載入。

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

## 檢查專案

在專案根目錄執行：

```bash
node tools/check-project.mjs
```

它會檢查 JS 語法、`index.html` 與延遲載入清單的檔案引用、HTML `onclick` 是否找得到對應函式，並列出首屏/延遲載入大小。缺少原專案的 `firebase-config.js` 或 `alphabet-trace-data.js` 時會顯示警告，不會假裝通過。

## 重要約定

- 目前仍使用一般 `<script>` 與全域函式，保留原本 `onclick="..."` 寫法，避免大改 HTML。
- 首屏腳本順序在 `index.html` 最下方，不要任意調換。
- 延遲模組清單在 `js/core/01-performance.js` 的 `FEATURE_MODULES`；新增模式時先登記，再到 `js/app/challenge-flow.js` 接入口。
- 不要把新模式直接加回 `index.html` 首屏，否則延遲載入效果會消失。
