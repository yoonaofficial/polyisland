# 效能優化說明

本次不是只拆檔案，而是針對首屏載入、資料讀取、畫面切換與連續重繪做了邏輯層優化。

## 已完成的優化

### 1. 首屏延遲載入

舊版首屏會載入全部 15 個 JS 模組，包含語音辨識與所有學習模式。

新版首屏只載入地圖、帳號、進度與流程需要的 12 個本機 JS；Ladder、語音、音訊、作答版面與各學習模式改為延遲載入。點支援題型的地圖節點時才載入 `ladder.js`，選路線後、扣金幣前再確認題型模組載入成功。

以本次檔案大小計算（不含缺少的 `alphabet-trace-data.js`）：

- 新版首屏本機 JS：約 188 KiB。
- 新版延遲本機 JS：約 333 KiB（含內嵌音效的 `audio.js` 約 143 KiB）。
- 原單檔內嵌 JS 約 471 KiB，另加 Firebase 設定與字母資料；首屏 JS 解析量約減少六成。

實際時間仍受網路、裝置、Firebase SDK 與題庫 API 影響。音效內嵌後第一次進入需要音訊的模式會下載較大的 `audio.js`，之後由瀏覽器快取。

另外：

- Firebase SDK 從 `<head>` 移到 body 最下方，避免阻塞第一畫面繪製。
- `alphabet-trace-data.js` 不再首屏載入，只在 0A 地圖或字母臨摹需要時載入。
- 外部服務加 `preconnect`。
- 非首屏圖片加 `loading="lazy"` 與 `decoding="async"`。
- 使用者碰到關卡節點時先預載模式；進入地圖後在瀏覽器空閒時預載共用語音模組。

### 2. 題庫快取與背景更新

舊流程在登入、按進入遊戲、切換語言時常強制等五支 GAS API 回來。

新版改為 stale-while-revalidate：

- 有快取：先用快取畫地圖，背景更新。
- 無快取：才等待網路。
- 快取合併成單一 `category_data_v2_<category>`，減少多次 `JSON.parse` / `JSON.stringify`。
- 快取寫入排到瀏覽器空閒時間。
- 相同 GAS 請求會去重；同一語言的背景更新最多每分鐘一次，避免登入後立刻進入遊戲就重複打五支 API。
- 一般請求不再用 `Date.now()` 打破 HTTP 快取；只有明確強制同步才加時間參數。
- 單一資料集抓取失敗時保留舊快取，不把地圖洗成空白。
- 背景更新後若地圖結構沒變，不重畫地圖，避免捲動位置跳動。

`forceClearAndSync()` 仍保留為「清快取並等最新資料」的明確入口。

### 3. 題庫索引

舊版地圖渲染會把五份資料合併後反覆 `filter` / `some`，每一課都掃描各資料集；進入模式時也再掃描全部題目。

新版在題庫載入後建立 Map 索引：

- dataset + level + unit + lesson → 題目陣列
- level → units
- level + unit → lessons
- level + unit + lesson → 可用模式
- 單字干擾選項候選值

地圖、單字卡、語法、單字、句子、對話入口都改查索引。

### 4. 減少 DOM 重繪與 layout thrashing

- 地圖節點、階段按鈕、排行榜、好友、日曆、程度選單、單字卡選項、語法題目/選項、字塊、單字選項改用 `DocumentFragment` 整批換上 DOM。
- 地圖 SVG 路徑先一次讀完所有節點位置，再一次寫入；路徑沒變不重寫。
- 地圖渲染加 render key；資料、程度、階段、完成狀態沒變時不重建節點。
- 畫面切換只移除上一頁的 `active`，不再每次掃描所有 `.step-page`。
- DOM 元素以 `byId()` 快取；文字、HTML、display、class 只在真的改變時寫入。
- 排行榜與好友排行榜加 60 秒快取；新增/移除好友會失效。
- 個人資料、程度選單、日曆、每日任務加 render signature，內容沒變不重畫。
- 最佳成績查詢加記憶體快取，地圖不再為每顆節點反覆讀 localStorage。

### 5. 連續互動優化

- 作答版面 `fitSlotText()`：MutationObserver / ResizeObserver 先合併到同一幀；字體大小用估算縮放，減少舊版最多 14 次讀寫交錯造成的強制重排。
- 結果區同步快取相關元素，只更新改變的 class/display。
- 語法打字機改用 `requestAnimationFrame` 與 text node append，不再每 35ms 用 substring 重寫整段並讀 `scrollHeight`。
- 字母臨摹改為增量畫線段、快取 Canvas rect、pointermove 合併到同一幀、過濾太小的移動點；不再每移動一次就重畫全部筆劃並讀 bounding rect。
- 字塊觸控拖曳只在 drop target 改變時更新 class，並合併到同一幀。
- 語音辨識 interim 結果只在文字改變時更新 DOM。
- 有效學習時間計時器只在關卡 session 期間啟動，不再首屏常駐每秒醒來。
- 音檔/錄音維持修復後的原始邏輯，避免初始化順序造成故障；效能靠延遲載入與快取，不再改播放/錄音核心。

### 6. CSS 合成成本

- 常用按鈕的 `transition: all` 改為只過渡 transform、顏色、邊框、opacity、陰影。
- 手機上降低 backdrop blur 半徑，保留視覺但減少 GPU 成本。
- 目前地圖節點、頭像、錄音按鈕才使用 `will-change: transform`。
- 支援 `prefers-reduced-motion` 時停用無限動畫。
- 排行榜、日曆、語法題目加 layout/style containment。

## 還沒做、之後可量測再決定的事

這些不是忘記，而是需要真實裝置與原專案檔案量測後再決定，避免為了優化破壞流程：

1. **拆 HTML template**：目前所有模式畫面 DOM 仍在 `index.html`。若首屏 DOM 解析仍慢，可把模式畫面拆成 template 或延遲注入，但要同步處理大量 ID 與事件。
2. **Firebase SDK 延遲載入**：目前登入是入口流程，所以保留首屏。若要再瘦首屏，需先設計未登入畫面與登入狀態恢復流程。
3. **IndexedDB 題庫快取**：目前用合併 localStorage + 空閒寫入。若題庫非常大、localStorage 解析仍卡頓，可改 IndexedDB 非同步讀寫。
4. **FontAwesome 子集化**：目前載入完整 FontAwesome CSS。若圖示清單固定，可改成本地 SVG sprite 或子集字型。
5. **地圖虛擬列表**：若單一階段節點非常多，可做虛擬化；但要處理 SVG 路徑與捲動定位，需先確認實際節點數。
6. **圖片/音效預載策略**：目前只做 lazy image 與模組預載。若要預載下一題音檔，需依題目資料與網路狀況設計，避免浪費流量。

## 建議量測方式

放回 `alphabet-trace-data.js` 後，在真實手機或 Chrome DevTools 量測：

1. 首次開啟到歡迎畫面可點的時間。
2. 已登入且有快取時，按「進入遊戲」到地圖出現的時間。
3. 地圖切換程度/階段的 frame time。
4. 進入每個模式第一次與第二次的時間差（第一次含延遲載入，第二次應接近即時）。
5. 語法打字機、字母臨摹、字塊拖曳時的 FPS / long tasks。
6. 清除快取後第一次載入題庫的時間與失敗情境。

若要回報卡頓，請附上：裝置、瀏覽器、程度/階段、模式、是否第一次進入、網路狀況。這樣可以直接對照 `docs/ARCHITECTURE.md` 找對應檔案。
